// 侧边栏 UI：纯 DOM 实现（无框架），所有节点都活在 Shadow DOM 内。
// 结构说明：
//   .k-launcher  折叠时贴在右侧的启动按钮
//   .k-panel     主面板（头部 / 消息列表 / 输入区）
//   .k-drawer    历史会话抽屉
// 输入区参考 Kimi 浏览器插件：一体化圆角输入卡片 + 图标工具条（@ 标签页 / 附带本页 /
// 添加文件图片 / 权限模式）+ 圆形发送按钮；附件以 chips 形式展示在输入框上方。
// 只有静态骨架用 innerHTML 写入（不含任何运行时数据 / 模型输出）。

import {
  CONFIG_KEY,
  DEFAULT_CONFIG,
  LIMITS,
  PERMISSION_MODES,
  normalizeConfig,
  normalizePermissionMode,
  resolveActiveModel
} from '../shared/config.js';
import {
  buildPageContextBlock,
  buildPageTaskPrompt,
  buildSelectionPrompt,
  buildTabContextBlock,
  composeMessages,
  hasAttachmentPayload
} from '../shared/prompts.js';
import { filterModels, mergeModels } from '../shared/models.js';
import { countChars, formatRelativeTime, truncateTitle } from '../shared/text.js';
import { MSG, PORT_CHAT, PORT_MSG } from '../shared/messages.js';
import { renderMarkdown } from './markdown.js';
import { extractPageText } from './page-text.js';
import { makeAttachmentId, readFiles } from './attachments.js';
import { ICONS, iconNode } from './icons.js';
import { SIDEBAR_CSS } from './styles.js';
import {
  appendMessage,
  createThread,
  didStorageReadFail,
  loadModelsCache,
  loadThreads,
  loadUiState,
  saveThreads,
  saveUiState
} from './store.js';

const SKELETON = `
<div class="k-root" data-open="false">
  <button class="k-launcher" type="button" title="打开 AI 侧边栏（Alt+K）" aria-label="打开 AI 侧边栏">${ICONS.spark}</button>
  <aside class="k-panel" role="dialog" aria-label="AI 侧边栏">
    <header class="k-header">
      <div class="k-brand"><span class="k-logo">${ICONS.spark}</span><span class="k-title">AI 侧边栏</span></div>
      <div class="k-header-actions">
        <button class="k-icon-btn" type="button" data-act="new" title="新建对话" aria-label="新建对话">${ICONS.plus}</button>
        <button class="k-icon-btn" type="button" data-act="history" title="历史对话" aria-label="历史对话">${ICONS.history}</button>
        <button class="k-icon-btn" type="button" data-act="settings" title="设置" aria-label="设置">${ICONS.gear}</button>
        <button class="k-icon-btn" type="button" data-act="theme" title="主题：跟随系统" aria-label="切换主题">${ICONS.theme}</button>
        <button class="k-icon-btn" type="button" data-act="collapse" title="收起（Alt+K）" aria-label="收起">${ICONS.close}</button>
      </div>
    </header>
    <div class="k-list" role="log"></div>
    <div class="k-notice" hidden>
      <span class="k-notice-text"></span>
      <button class="k-notice-btn" type="button" hidden></button>
      <button class="k-notice-btn k-notice-btn-alt" type="button" data-act="settings-inline" hidden>去设置</button>
    </div>
    <div class="k-approval" hidden>
      <span class="k-approval-icon">${ICONS.shieldCheck}</span>
      <div class="k-approval-body">
        <div class="k-approval-title">需要你的审批</div>
        <div class="k-approval-text"></div>
      </div>
      <div class="k-approval-actions">
        <button class="k-approval-btn" type="button" data-act="approval-cancel">取消</button>
        <button class="k-approval-btn k-approval-allow" type="button" data-act="approval-allow">允许并发送</button>
      </div>
    </div>
    <div class="k-composer-wrap">
      <div class="k-model-pop" hidden>
        <div class="k-model-pop-head">
          <span class="k-model-pop-title">选择模型</span>
          <button class="k-icon-btn" type="button" data-act="models-refresh" title="刷新模型列表" aria-label="刷新模型列表">${ICONS.refresh}</button>
        </div>
        <input class="k-model-search" type="search" placeholder="搜索模型…（ID 或名称）" aria-label="搜索模型" autocomplete="off" spellcheck="false" />
        <div class="k-model-list" role="listbox" aria-label="可用模型"></div>
        <div class="k-model-state" role="status" aria-live="polite"></div>
        <div class="k-model-manual">
          <input class="k-model-manual-input" type="text" placeholder="手动输入模型 ID" aria-label="自定义模型 ID" autocomplete="off" spellcheck="false" />
          <button class="k-model-add" type="button" data-act="model-add">添加并使用</button>
        </div>
      </div>
      <div class="k-tab-pop" hidden>
        <div class="k-tab-pop-head">
          <span class="k-tab-pop-title">引用标签页</span>
          <button class="k-icon-btn" type="button" data-act="tabs-refresh" title="刷新标签页列表" aria-label="刷新标签页列表">${ICONS.refresh}</button>
        </div>
        <input class="k-tab-search" type="search" placeholder="搜索标签页…（标题或网址）" aria-label="搜索标签页" autocomplete="off" spellcheck="false" />
        <div class="k-tab-list" role="listbox" aria-label="打开的标签页"></div>
        <div class="k-tab-state" role="status" aria-live="polite"></div>
        <div class="k-tab-pop-foot">选中的标签页正文会随下一条消息发送，最多 ${LIMITS.MAX_TAB_ATTACHMENTS} 个。</div>
      </div>
      <div class="k-perm-pop" hidden role="menu" aria-label="权限模式">
        <button class="k-perm-item" type="button" role="menuitemradio" data-perm="ask">
          <span class="k-perm-icon k-perm-icon-ask">${ICONS.shieldCheck}</span>
          <span class="k-perm-text">
            <span class="k-perm-name">需要审批</span>
            <span class="k-perm-desc">读取其它标签页内容前，先征求你的同意</span>
          </span>
          <span class="k-perm-check">${ICONS.check}</span>
        </button>
        <button class="k-perm-item" type="button" role="menuitemradio" data-perm="auto">
          <span class="k-perm-icon k-perm-icon-auto">${ICONS.shield}</span>
          <span class="k-perm-text">
            <span class="k-perm-name">完全授权</span>
            <span class="k-perm-desc">不再询问，直接读取所选标签页内容</span>
          </span>
          <span class="k-perm-check">${ICONS.check}</span>
        </button>
      </div>
      <form class="k-composer">
        <div class="k-attach-row" hidden></div>
        <textarea class="k-input" rows="1" placeholder="问点什么… 输入 @ 引用标签页" aria-label="输入消息"></textarea>
        <div class="k-composer-bar">
          <div class="k-tool-group">
            <button class="k-tool-btn" type="button" data-act="tabs" title="引用标签页（@）" aria-label="引用标签页" aria-haspopup="listbox" aria-expanded="false">${ICONS.at}</button>
            <button class="k-tool-btn" type="button" data-act="page" aria-pressed="true" title="附带当前网页正文" aria-label="附带当前网页正文">${ICONS.page}</button>
            <button class="k-tool-btn" type="button" data-act="attach" title="添加文件或图片" aria-label="添加文件或图片">${ICONS.paperclip}</button>
            <button class="k-tool-btn k-perm-btn" type="button" data-act="perm" title="权限模式" aria-label="权限模式" aria-haspopup="menu" aria-expanded="false">${ICONS.shieldCheck}</button>
          </div>
          <div class="k-bar-right">
            <button class="k-model-btn" type="button" data-act="model" title="切换模型（当前使用中的模型）" aria-haspopup="listbox" aria-expanded="false">
              <span class="k-model-name"></span>
              <span class="k-model-caret" aria-hidden="true">${ICONS.chevronDown}</span>
            </button>
            <button class="k-send" type="submit" title="发送" aria-label="发送">${ICONS.arrowUp}</button>
            <button class="k-stop" type="button" hidden title="停止生成" aria-label="停止生成">${ICONS.stop}</button>
          </div>
        </div>
      </form>
      <input class="k-file-input" type="file" multiple hidden
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,.txt,.md,.markdown,.json,.jsonl,.csv,.tsv,.log,.xml,.yml,.yaml,.toml,.ini,.conf,.js,.mjs,.cjs,.ts,.tsx,.jsx,.py,.c,.h,.cpp,.hpp,.cc,.java,.go,.rs,.rb,.php,.sh,.bat,.ps1,.sql,.html,.htm,.css,.scss,.less,.vue,.svelte,.swift,.kt,.lua,.r" />
    </div>
    <div class="k-drawer" hidden>
      <div class="k-drawer-panel">
        <div class="k-drawer-head">
          <span>历史对话</span>
          <button class="k-icon-btn" type="button" data-act="close-drawer" title="关闭" aria-label="关闭历史对话">${ICONS.close}</button>
        </div>
        <div class="k-drawer-list"></div>
        <div class="k-drawer-foot">最多保留 ${LIMITS.MAX_THREADS} 个会话，每个会话最多 ${LIMITS.MAX_MESSAGES_PER_THREAD} 条消息，超出后自动淘汰最早的记录。</div>
      </div>
    </div>
  </aside>
</div>
`;

/** 主题循环顺序 */
const THEME_ORDER = ['auto', 'light', 'dark'];
const THEME_LABEL = { auto: '跟随系统', light: '浅色', dark: '深色' };

/** 从 URL 提取域名（失败返回原串） */
function urlHost(url) {
  try {
    return new URL(url).hostname || url;
  } catch {
    return String(url || '');
  }
}

export class Sidebar {
  /**
   * @param {HTMLElement} host Shadow 宿主元素
   * @param {ShadowRoot} shadowRoot
   */
  constructor(host, shadowRoot) {
    this.host = host;
    this.shadow = shadowRoot;

    this.container = null;
    this.root = null;
    this.refs = {};

    this.threads = [];
    this.activeId = '';
    this.collapsed = true;
    this.pageContext = true;
    this.theme = 'auto';
    /** 权限模式：ask=需要审批，auto=完全授权 */
    this.permissionMode = PERMISSION_MODES.ASK;

    this.config = normalizeConfig(DEFAULT_CONFIG);
    this.stream = null;
    this.autoScroll = true;
    this.noticeAction = null;
    this.lastPageBlock = '';
    this.pageCache = null;
    this.saveTimer = 0;
    this.mounted = false;
    /** 请求序号：用于丢弃"配置读取期间用户已停止/切换"的过期请求 */
    this.requestToken = 0;
    /** 是否有一条请求正在准备或进行中（含 await 读取配置的窗口期） */
    this.busy = false;

    // ---- 输入区附件（发送前暂存）----
    /** @type {Array<{kind: string, id: string}>} */
    this.attachments = [];
    /** 等待审批的发送内容 */
    this.pendingSend = null;

    // ---- 模型选择器状态 ----
    this.models = [];
    this.modelsState = 'idle';
    this.modelsError = '';
    this.modelsFetchedAt = 0;
    this.modelMenuOpen = false;
    this.modelsToken = 0;
    this.modelQuery = '';

    // ---- 标签页选择器状态 ----
    this.tabs = [];
    this.tabsState = 'idle';
    this.tabsError = '';
    this.tabMenuOpen = false;
    this.tabsToken = 0;
    this.tabQuery = '';
    /** 输入框中触发 @ 菜单的位置；-1 表示由按钮触发 */
    this.atIndex = -1;

    // ---- 权限菜单状态 ----
    this.permMenuOpen = false;

    /** 点击弹层外部的监听器（destroy 时要摘掉） */
    this.outsideHandler = null;
    /** chrome.storage.onChanged 监听器（配置变更时同步模型按钮） */
    this.configChangeHandler = null;
  }

  // -------------------------------------------------------------------------
  // 初始化
  // -------------------------------------------------------------------------

  async mount() {
    if (this.mounted) return;
    this.mounted = true;

    const style = document.createElement('style');
    style.textContent = SIDEBAR_CSS;
    this.shadow.appendChild(style);

    const container = document.createElement('div');
    container.innerHTML = SKELETON;
    this.shadow.appendChild(container);
    this.container = container;

    this.root = container.querySelector('.k-root');
    this.refs = {
      root: this.root,
      launcher: container.querySelector('.k-launcher'),
      panel: container.querySelector('.k-panel'),
      list: container.querySelector('.k-list'),
      chip: container.querySelector('[data-act="page"]'),
      notice: container.querySelector('.k-notice'),
      noticeText: container.querySelector('.k-notice-text'),
      noticeBtn: container.querySelector('.k-notice-btn'),
      noticeBtnAlt: container.querySelector('.k-notice-btn-alt'),
      approval: container.querySelector('.k-approval'),
      approvalText: container.querySelector('.k-approval-text'),
      composer: container.querySelector('.k-composer'),
      composerWrap: container.querySelector('.k-composer-wrap'),
      attachRow: container.querySelector('.k-attach-row'),
      fileInput: container.querySelector('.k-file-input'),
      input: container.querySelector('.k-input'),
      send: container.querySelector('.k-send'),
      stop: container.querySelector('.k-stop'),
      modelBtn: container.querySelector('.k-model-btn'),
      modelName: container.querySelector('.k-model-name'),
      modelPop: container.querySelector('.k-model-pop'),
      modelSearch: container.querySelector('.k-model-search'),
      modelList: container.querySelector('.k-model-list'),
      modelState: container.querySelector('.k-model-state'),
      modelInput: container.querySelector('.k-model-manual-input'),
      tabBtn: container.querySelector('[data-act="tabs"]'),
      tabPop: container.querySelector('.k-tab-pop'),
      tabSearch: container.querySelector('.k-tab-search'),
      tabList: container.querySelector('.k-tab-list'),
      tabState: container.querySelector('.k-tab-state'),
      permBtn: container.querySelector('.k-perm-btn'),
      permPop: container.querySelector('.k-perm-pop'),
      themeBtn: container.querySelector('[data-act="theme"]'),
      drawer: container.querySelector('.k-drawer'),
      drawerList: container.querySelector('.k-drawer-list')
    };

    const [threads, state] = await Promise.all([loadThreads(), loadUiState()]);
    // 读取失败 != 没有历史：此时若照常写回，会把磁盘上已有的会话全部覆盖掉。
    if (didStorageReadFail()) {
      this.storageBroken = true;
      this.storageWarned = true;
      setTimeout(() => {
        this.showNotice({ message: '读取历史失败：本次对话不会保存，以免覆盖已有记录。刷新页面可重试。' });
      }, 0);
    }
    this.threads = threads.length ? threads : [createThread()];
    this.collapsed = state.collapsed;
    this.pageContext = state.pageContext;
    this.theme = state.theme;
    this.permissionMode = normalizePermissionMode(state.permissionMode);

    const restored = this.threads.find((thread) => thread.id === state.activeThreadId);
    this.activeId = restored ? restored.id : this.threads[0].id;

    await this.ensureConfig();
    try {
      const cache = await loadModelsCache();
      if (cache && cache.models.length && cache.baseUrl === this.config.baseUrl) {
        this.models = cache.models;
        this.modelsState = 'ok';
        this.modelsFetchedAt = cache.at || 0;
      }
    } catch {
      // 缓存读取失败不影响使用
    }
    this.updateModelButton();

    this.applyTheme();
    this.updatePageChip();
    this.updatePermButton();
    this.renderAttachRow();
    this.renderThread();
    this.bindEvents();
    this.updateSendState();
    this.setCollapsed(this.collapsed, { persist: false });
  }

  bindEvents() {
    const {
      launcher, panel, list, input, composer, stop, drawer, drawerList, noticeBtn,
      modelSearch, modelInput, modelList, tabSearch, tabList, attachRow, fileInput, permPop
    } = this.refs;

    launcher.addEventListener('click', () => this.setCollapsed(false));

    // 页面被关闭 / 切走前补一次落盘
    window.addEventListener('pagehide', () => this.flushPersist());

    // 面板内所有带 data-act 的按钮统一走委托
    panel.addEventListener('click', (event) => {
      const actionButton = event.target && event.target.closest ? event.target.closest('[data-act]') : null;
      if (!actionButton) return;
      const act = actionButton.dataset.act;
      if (!act) return;
      event.preventDefault();
      this.handleAction(act);
    });

    composer.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submitComposer();
    });

    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      if (event.isComposing || event.keyCode === 229) return;
      // @ 菜单展开时 Enter 选中第一个匹配项，而不是发送
      if (this.tabMenuOpen) {
        const first = this.visibleTabs()[0];
        if (first) {
          event.preventDefault();
          this.pickTab(first);
          return;
        }
      }
      if (event.shiftKey) return;
      event.preventDefault();
      this.submitComposer();
    });

    input.addEventListener('input', () => {
      this.autoGrow();
      this.updateSendState();
      this.detectAtTrigger();
    });

    // 粘贴图片：直接转为附件
    input.addEventListener('paste', (event) => {
      const items = event.clipboardData && event.clipboardData.items ? Array.from(event.clipboardData.items) : [];
      const files = items
        .filter((item) => item.kind === 'file' && /^image\//i.test(item.type || ''))
        .map((item) => item.getAsFile())
        .filter(Boolean);
      if (!files.length) return;
      event.preventDefault();
      void this.addFiles(files);
    });

    // 拖拽文件 / 图片到输入区
    composer.addEventListener('dragover', (event) => {
      if (event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files')) {
        event.preventDefault();
        composer.dataset.drag = 'true';
      }
    });
    composer.addEventListener('dragleave', () => {
      delete composer.dataset.drag;
    });
    composer.addEventListener('drop', (event) => {
      delete composer.dataset.drag;
      const files = event.dataTransfer ? Array.from(event.dataTransfer.files || []) : [];
      if (!files.length) return;
      event.preventDefault();
      void this.addFiles(files);
    });

    fileInput.addEventListener('change', () => {
      const files = Array.from(fileInput.files || []);
      fileInput.value = '';
      if (files.length) void this.addFiles(files);
    });

    // 附件 chips 的移除按钮
    attachRow.addEventListener('click', (event) => {
      const removeBtn = event.target && event.target.closest ? event.target.closest('[data-remove]') : null;
      if (!removeBtn) return;
      event.preventDefault();
      const key = removeBtn.dataset.remove;
      if (key === 'page') {
        this.togglePageContext();
        return;
      }
      this.attachments = this.attachments.filter((item) => item.id !== key);
      this.renderAttachRow();
      this.updateSendState();
      if (this.tabMenuOpen) this.renderTabList();
    });

    list.addEventListener('scroll', () => {
      this.autoScroll = this.isNearBottom();
    });

    stop.addEventListener('click', () => this.stopStream());

    noticeBtn.addEventListener('click', () => {
      const action = this.noticeAction;
      this.clearNotice();
      if (typeof action === 'function') action();
    });

    // 历史抽屉内的会话操作
    drawerList.addEventListener('click', (event) => {
      const row = event.target && event.target.closest ? event.target.closest('.k-thread') : null;
      if (!row) return;
      const threadId = row.dataset.id;
      if (!threadId) return;
      const actionButton = event.target.closest('.k-thread-action');
      if (actionButton) {
        event.preventDefault();
        event.stopPropagation();
        if (actionButton.dataset.action === 'delete-thread') this.deleteThread(threadId);
        else if (actionButton.dataset.action === 'rename-thread') this.beginRename(threadId, row);
        return;
      }
      this.switchThread(threadId);
    });

    drawer.addEventListener('mousedown', (event) => {
      if (event.target === drawer) this.closeDrawer();
    });

    // ---- 模型选择器 ----
    modelSearch.addEventListener('input', () => {
      this.modelQuery = modelSearch.value;
      this.renderModelList();
      this.renderModelState();
    });
    modelSearch.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        const first = this.visibleModels()[0];
        if (first) this.selectModel(first.id);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        this.focusModelItem(0);
      }
    });

    modelInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      this.addCustomModel();
    });

    modelList.addEventListener('click', (event) => {
      const item = event.target && event.target.closest ? event.target.closest('.k-model-item') : null;
      if (!item) return;
      event.preventDefault();
      const id = typeof item.modelId === 'string' ? item.modelId : '';
      this.selectModel(id);
    });
    modelList.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = Array.from(modelList.querySelectorAll('.k-model-item'));
      const index = items.indexOf(document.activeElement);
      if (index === -1) return;
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? Math.min(items.length - 1, index + 1) : Math.max(0, index - 1);
      items[next].focus();
    });

    // ---- 标签页选择器 ----
    tabSearch.addEventListener('input', () => {
      this.tabQuery = tabSearch.value;
      this.renderTabList();
      this.renderTabState();
    });
    tabSearch.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        const first = this.visibleTabs()[0];
        if (first) this.pickTab(first);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        const first = tabList.querySelector('.k-tab-item');
        if (first) first.focus();
      }
    });
    tabList.addEventListener('click', (event) => {
      const item = event.target && event.target.closest ? event.target.closest('.k-tab-item') : null;
      if (!item || !item.tabData) return;
      event.preventDefault();
      this.pickTab(item.tabData);
    });
    tabList.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = Array.from(tabList.querySelectorAll('.k-tab-item'));
      const index = items.indexOf(document.activeElement);
      if (index === -1) return;
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? Math.min(items.length - 1, index + 1) : Math.max(0, index - 1);
      items[next].focus();
    });

    // ---- 权限菜单 ----
    permPop.addEventListener('click', (event) => {
      const item = event.target && event.target.closest ? event.target.closest('[data-perm]') : null;
      if (!item) return;
      event.preventDefault();
      this.setPermissionMode(item.dataset.perm);
    });

    // 点击任何弹层 / 触发按钮之外的地方：关闭全部弹层
    this.outsideHandler = (event) => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (this.modelMenuOpen && !path.includes(this.refs.modelPop) && !path.includes(this.refs.modelBtn)) {
        this.closeModelMenu();
      }
      if (this.tabMenuOpen && !path.includes(this.refs.tabPop) && !path.includes(this.refs.tabBtn) && !path.includes(this.refs.input)) {
        this.closeTabMenu();
      }
      if (this.permMenuOpen && !path.includes(this.refs.permPop) && !path.includes(this.refs.permBtn)) {
        this.closePermMenu();
      }
    };
    document.addEventListener('mousedown', this.outsideHandler, true);

    // 设置页 / 其他标签页改了配置时，面板按钮立刻跟随
    this.configChangeHandler = (changes, areaName) => {
      if (areaName !== 'local' || !changes || !changes[CONFIG_KEY]) return;
      const newValue = changes[CONFIG_KEY].newValue;
      this.config = normalizeConfig(newValue);
      this.updateModelButton();
      if (this.modelMenuOpen) {
        this.renderModelList();
        this.renderModelState();
      }
    };
    try {
      chrome.storage.onChanged.addListener(this.configChangeHandler);
    } catch {
      this.configChangeHandler = null;
    }

    // Esc：依次关闭弹层 → 审批 → 抽屉 → 面板
    this.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (this.modelMenuOpen) {
        event.stopPropagation();
        this.closeModelMenu();
        this.refs.modelBtn.focus();
        return;
      }
      if (this.tabMenuOpen) {
        event.stopPropagation();
        this.closeTabMenu();
        this.refs.input.focus();
        return;
      }
      if (this.permMenuOpen) {
        event.stopPropagation();
        this.closePermMenu();
        this.refs.permBtn.focus();
        return;
      }
      if (this.pendingSend) {
        this.cancelApproval();
        return;
      }
      if (this.refs.drawer.dataset.open === 'true') {
        this.closeDrawer();
        return;
      }
      if (!this.collapsed) this.setCollapsed(true);
    });
  }

  handleAction(act) {
    switch (act) {
      case 'new':
        this.newThread();
        break;
      case 'history':
        this.openDrawer();
        break;
      case 'settings':
        this.openOptions();
        break;
      case 'theme':
        this.cycleTheme();
        break;
      case 'collapse':
        this.setCollapsed(true);
        break;
      case 'page':
        this.togglePageContext();
        break;
      case 'summarize':
        void this.runPageTask('summary');
        break;
      case 'points':
        void this.runPageTask('points');
        break;
      case 'close-drawer':
        this.closeDrawer();
        break;
      case 'model':
        this.toggleModelMenu();
        break;
      case 'models-refresh':
        void this.loadModels({ silent: false });
        break;
      case 'model-add':
        this.addCustomModel();
        break;
      case 'tabs':
        this.toggleTabMenu();
        break;
      case 'tabs-refresh':
        void this.loadTabs({ silent: false });
        break;
      case 'attach':
        this.refs.fileInput.click();
        break;
      case 'perm':
        this.togglePermMenu();
        break;
      case 'approval-allow':
        this.approveSend();
        break;
      case 'approval-cancel':
        this.cancelApproval();
        break;
      case 'retry':
        this.retryLast();
        break;
      case 'settings-inline':
        this.openOptions();
        break;
      default:
        break;
    }
  }

  // -------------------------------------------------------------------------
  // 折叠 / 主题 / 页面上下文
  // -------------------------------------------------------------------------

  toggle() {
    this.setCollapsed(!this.collapsed);
  }

  setCollapsed(collapsed, options = {}) {
    const next = !!collapsed;
    const changed = next !== this.collapsed;
    this.collapsed = next;
    this.root.dataset.open = String(!next);

    if (next) {
      this.stopStream();
      this.closeDrawer();
      this.closeModelMenu();
      this.closeTabMenu();
      this.closePermMenu();
      this.cancelApproval();
    } else {
      this.autoScroll = true;
      this.renderAttachRow();
      this.scrollToBottom(true);
      const shouldFocus = options.focus === true || (options.focus !== false && changed);
      if (shouldFocus) {
        setTimeout(() => {
          try {
            this.refs.input.focus({ preventScroll: true });
          } catch {
            // 忽略：部分页面禁止聚焦
          }
        }, 80);
      }
    }

    if (options.persist !== false && changed) this.persistUi();
  }

  openPanel() {
    this.setCollapsed(false);
  }

  cycleTheme() {
    const current = THEME_ORDER.indexOf(this.theme);
    this.theme = THEME_ORDER[(current + 1) % THEME_ORDER.length];
    this.applyTheme();
    this.persistUi();
  }

  applyTheme() {
    if (!this.root) return;
    if (this.theme === 'auto') this.root.removeAttribute('data-theme');
    else this.root.dataset.theme = this.theme;
    if (this.refs.themeBtn) this.refs.themeBtn.title = '主题：' + (THEME_LABEL[this.theme] || '跟随系统');
  }

  togglePageContext() {
    this.pageContext = !this.pageContext;
    this.updatePageChip();
    this.renderAttachRow();
    this.persistUi();
  }

  updatePageChip() {
    const chip = this.refs.chip;
    if (!chip) return;
    chip.setAttribute('aria-pressed', String(!!this.pageContext));
    chip.title = this.pageContext ? '已附带当前网页正文（点击关闭）' : '附带当前网页正文';
  }

  safeExtractPage() {
    try {
      return extractPageText(document, { maxChars: LIMITS.MAX_PAGE_CHARS });
    } catch {
      return { title: '', url: '', text: '', chars: 0, truncated: false, source: 'error' };
    }
  }

  /** 3 秒内复用同一页面的抽取结果，避免反复扫描 DOM */
  getPage() {
    const now = Date.now();
    let href = '';
    try {
      href = location.href;
    } catch {
      href = '';
    }
    if (this.pageCache && this.pageCache.href === href && now - this.pageCache.at < 3000) return this.pageCache.page;
    const page = this.safeExtractPage();
    this.pageCache = { href, at: now, page };
    return page;
  }

  // -------------------------------------------------------------------------
  // 附件（输入区暂存 + chips 渲染）
  // -------------------------------------------------------------------------

  /** 添加文件 / 图片（按钮、粘贴、拖拽共用入口） */
  async addFiles(files) {
    const { added, errors } = await readFiles(files);
    this.addAttachments(added);
    if (errors.length) this.showNotice({ message: errors.join('\n') });
  }

  /** 把附件对象并入输入区（带数量上限与去重） */
  addAttachments(list) {
    let overflow = false;
    for (const item of Array.isArray(list) ? list : []) {
      if (!item || !item.kind) continue;
      if (item.kind === 'quote') {
        this.attachments = this.attachments.filter((existing) => existing.kind !== 'quote');
        this.attachments.unshift(item);
        continue;
      }
      if (item.kind === 'tab') {
        const tabs = this.attachments.filter((existing) => existing.kind === 'tab');
        if (tabs.some((existing) => existing.tabId === item.tabId)) continue;
        if (tabs.length >= LIMITS.MAX_TAB_ATTACHMENTS) {
          overflow = true;
          continue;
        }
        this.attachments.push(item);
        continue;
      }
      const files = this.attachments.filter((existing) => existing.kind === 'file' || existing.kind === 'image');
      if (files.length >= LIMITS.MAX_FILE_ATTACHMENTS) {
        overflow = true;
        continue;
      }
      this.attachments.push(item);
    }
    if (overflow) {
      this.showNotice({ message: '附件数量已达上限（标签页 ' + LIMITS.MAX_TAB_ATTACHMENTS + ' 个，文件/图片 ' + LIMITS.MAX_FILE_ATTACHMENTS + ' 个）' });
    }
    this.renderAttachRow();
    this.updateSendState();
    if (this.tabMenuOpen) this.renderTabList();
  }

  /** 渲染输入区上方的附件 chips（含「当前页面」开关 chip） */
  renderAttachRow() {
    const row = this.refs.attachRow;
    if (!row) return;
    row.textContent = '';

    if (this.pageContext) {
      const page = this.getPage();
      const chip = document.createElement('span');
      chip.className = 'k-attach-chip k-attach-page';
      chip.appendChild(iconNode('globe'));
      const label = document.createElement('span');
      label.className = 'k-attach-label';
      label.textContent = page.title ? truncateTitle(page.title, 14) : '当前页面';
      label.title = '附带当前网页正文' + (page.text ? '（' + countChars(page.text) + ' 字）' : '（暂无可提取正文）');
      chip.appendChild(label);
      chip.appendChild(this.makeRemoveButton('page', '移除当前页面'));
      row.appendChild(chip);
    }

    for (const item of this.attachments) {
      const chip = document.createElement('span');
      chip.className = 'k-attach-chip';
      if (item.kind === 'image') {
        chip.classList.add('k-attach-image');
        const img = document.createElement('img');
        img.className = 'k-attach-thumb';
        img.alt = item.name || '图片';
        img.src = item.dataUrl;
        chip.appendChild(img);
        const label = document.createElement('span');
        label.className = 'k-attach-label';
        label.textContent = truncateTitle(item.name || '图片', 10);
        chip.appendChild(label);
      } else if (item.kind === 'tab') {
        chip.appendChild(this.makeFavicon(item.favIconUrl));
        const label = document.createElement('span');
        label.className = 'k-attach-label';
        label.textContent = truncateTitle(item.title || urlHost(item.url), 14);
        label.title = item.title + '\n' + item.url;
        chip.appendChild(label);
      } else if (item.kind === 'quote') {
        chip.appendChild(iconNode('chat'));
        const label = document.createElement('span');
        label.className = 'k-attach-label';
        label.textContent = '引用：' + truncateTitle(item.text, 12);
        label.title = item.text;
        chip.appendChild(label);
      } else {
        chip.appendChild(iconNode('file'));
        const label = document.createElement('span');
        label.className = 'k-attach-label';
        label.textContent = truncateTitle(item.name || '文件', 14);
        label.title = item.name || '文件';
        chip.appendChild(label);
      }
      chip.appendChild(this.makeRemoveButton(item.id, '移除附件'));
      row.appendChild(chip);
    }

    row.hidden = row.childElementCount === 0;
  }

  makeRemoveButton(key, title) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'k-attach-remove';
    button.dataset.remove = key;
    button.title = title;
    button.setAttribute('aria-label', title);
    button.innerHTML = ICONS.close;
    return button;
  }

  /** 标签页 favicon：加载失败退回地球图标 */
  makeFavicon(favIconUrl) {
    if (favIconUrl) {
      const img = document.createElement('img');
      img.className = 'k-attach-favicon';
      img.alt = '';
      img.src = favIconUrl;
      img.addEventListener('error', () => {
        const fallback = iconNode('globe');
        if (img.parentNode) img.parentNode.replaceChild(fallback, img);
      }, { once: true });
      return img;
    }
    return iconNode('globe');
  }

  /** 发送按钮可用性：有文字或有附件才可发送 */
  updateSendState() {
    const { send, input } = this.refs;
    if (!send || !input) return;
    send.disabled = !input.value.trim() && !this.attachments.length;
  }

  // -------------------------------------------------------------------------
  // 消息渲染
  // -------------------------------------------------------------------------

  currentThread() {
    let thread = this.threads.find((item) => item.id === this.activeId);
    if (!thread) {
      thread = this.threads[0];
      if (thread) this.activeId = thread.id;
    }
    return thread || null;
  }

  ensureThread() {
    let thread = this.currentThread();
    if (!thread) {
      thread = createThread();
      this.threads.unshift(thread);
      this.activeId = thread.id;
    }
    return thread;
  }

  createMessageNode(message) {
    const wrap = document.createElement('div');
    wrap.className = 'k-msg k-msg-' + (message.role === 'user' ? 'user' : 'assistant');

    // 用户消息的附件展示（引用卡片 / 图片缩略图 / 文件与标签页 chip）
    if (message.role === 'user' && Array.isArray(message.attachments) && message.attachments.length) {
      const attach = document.createElement('div');
      attach.className = 'k-msg-attach';
      for (const item of message.attachments) {
        if (item.kind === 'quote') {
          const quote = document.createElement('div');
          quote.className = 'k-msg-quote';
          quote.textContent = item.text;
          quote.title = item.text;
          attach.appendChild(quote);
        } else if (item.kind === 'image') {
          const img = document.createElement('img');
          img.className = 'k-msg-image';
          img.alt = item.name || '图片';
          img.src = item.dataUrl;
          attach.appendChild(img);
        } else {
          const chip = document.createElement('span');
          chip.className = 'k-attach-chip k-attach-static';
          if (item.kind === 'tab') {
            chip.appendChild(this.makeFavicon(item.favIconUrl));
            const label = document.createElement('span');
            label.className = 'k-attach-label';
            label.textContent = truncateTitle(item.title || urlHost(item.url), 16);
            label.title = (item.title || '') + '\n' + item.url;
            chip.appendChild(label);
          } else {
            chip.appendChild(iconNode('file'));
            const label = document.createElement('span');
            label.className = 'k-attach-label';
            label.textContent = truncateTitle(item.name || '文件', 16);
            chip.appendChild(label);
          }
          attach.appendChild(chip);
        }
      }
      wrap.appendChild(attach);
    }

    if (String(message.content || '').trim() || message.role === 'assistant') {
      const bubble = document.createElement('div');
      bubble.className = 'k-bubble';
      const body = document.createElement('div');
      body.className = 'k-md';
      if (message.role === 'user') {
        body.textContent = message.content || '';
      } else {
        body.appendChild(renderMarkdown(message.content || '', { copyRoot: this.shadow }));
      }
      bubble.appendChild(body);
      wrap.appendChild(bubble);
    }

    if (message.role === 'user' && message.pageTitle) {
      const note = document.createElement('div');
      note.className = 'k-msg-note';
      note.textContent = '已附带页面：' + message.pageTitle;
      wrap.appendChild(note);
    }

    return { wrap, bubble: wrap.querySelector('.k-bubble'), body: wrap.querySelector('.k-md') };
  }

  renderEmptyState() {
    const wrap = document.createElement('div');
    wrap.className = 'k-empty';
    wrap.dataset.visible = 'true';

    const logo = document.createElement('div');
    logo.className = 'k-empty-logo';
    logo.innerHTML = ICONS.spark;
    wrap.appendChild(logo);

    const title = document.createElement('div');
    title.className = 'k-empty-title';
    title.textContent = '有什么可以帮你？';
    wrap.appendChild(title);

    const intro = document.createElement('div');
    intro.className = 'k-empty-sub';
    intro.textContent = '总结网页、解释选中文字，或直接提问。输入 @ 可以引用其它标签页。';
    wrap.appendChild(intro);

    const actions = document.createElement('div');
    actions.className = 'k-empty-actions';
    for (const [act, icon, label] of [
      ['summarize', 'summarize', '总结本页'],
      ['points', 'page', '本页要点']
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'k-suggest';
      button.dataset.act = act;
      button.appendChild(iconNode(icon));
      const text = document.createElement('span');
      text.textContent = label;
      button.appendChild(text);
      actions.appendChild(button);
    }
    wrap.appendChild(actions);

    if (!this.config.apiKey) {
      const hint = document.createElement('div');
      hint.className = 'k-empty-hint';
      hint.textContent = '首次使用请先在右上角设置中填写接口地址与 API Key。';
      wrap.appendChild(hint);
    }
    return wrap;
  }

  renderThread() {
    const list = this.refs.list;
    if (!list) return;
    list.textContent = '';
    const thread = this.ensureThread();
    if (!thread.messages.length) {
      list.appendChild(this.renderEmptyState());
    } else {
      for (const message of thread.messages) {
        list.appendChild(this.createMessageNode(message).wrap);
      }
    }
    this.autoScroll = true;
    this.scrollToBottom(true);
  }

  scrollToBottom(force = false) {
    const list = this.refs.list;
    if (!list) return;
    if (!force && !this.autoScroll) return;
    list.scrollTop = list.scrollHeight;
  }

  isNearBottom() {
    const list = this.refs.list;
    if (!list) return true;
    return list.scrollHeight - list.scrollTop - list.clientHeight < 48;
  }

  // -------------------------------------------------------------------------
  // 输入 / 发送
  // -------------------------------------------------------------------------

  autoGrow() {
    const input = this.refs.input;
    if (!input) return;
    input.style.height = 'auto';
    const height = Math.min(140, Math.max(36, input.scrollHeight || 36));
    input.style.height = height + 'px';
  }

  submitComposer() {
    const input = this.refs.input;
    if (!input) return;
    const value = input.value;
    if (!value.trim() && !this.attachments.length) return;
    if (this.stream || this.busy) {
      this.showNotice({ message: '正在生成回复，请等待完成或点击停止按钮。' });
      return;
    }
    this.closeTabMenu();

    // 权限模式 = 需要审批：读取其它标签页前先征求同意
    const tabCount = this.attachments.filter((item) => item.kind === 'tab').length;
    if (this.permissionMode === PERMISSION_MODES.ASK && tabCount > 0) {
      this.pendingSend = { text: value };
      this.refs.approvalText.textContent = '将读取 ' + tabCount + ' 个标签页的正文内容，并随本条消息发送给模型。';
      this.refs.approval.hidden = false;
      return;
    }

    input.value = '';
    this.autoGrow();
    const attachments = this.attachments;
    this.attachments = [];
    this.renderAttachRow();
    this.updateSendState();
    void this.send(value, { attachments });
  }

  /** 审批通过：执行暂存的发送 */
  approveSend() {
    const pending = this.pendingSend;
    this.pendingSend = null;
    this.refs.approval.hidden = true;
    if (!pending) return;
    const input = this.refs.input;
    input.value = '';
    this.autoGrow();
    const attachments = this.attachments;
    this.attachments = [];
    this.renderAttachRow();
    this.updateSendState();
    void this.send(pending.text, { attachments });
  }

  cancelApproval() {
    this.pendingSend = null;
    if (this.refs.approval) this.refs.approval.hidden = true;
  }

  /**
   * 发送一条用户消息。
   * @param {string} text
   * @param {{attachPage?: boolean, page?: object, attachments?: Array}} [options]
   */
  async send(text, options = {}) {
    const content = String(text === undefined || text === null ? '' : text).trim();
    const attachments = Array.isArray(options.attachments) ? options.attachments.slice() : [];
    if (!content && !hasAttachmentPayload(attachments)) return;
    if (this.stream || this.busy) {
      this.showNotice({ message: '正在生成回复，请等待完成或点击停止按钮。' });
      return;
    }
    this.openPanel();
    this.clearNotice();
    this.busy = true;
    this.setStreamingUI(true);
    this.requestToken += 1;
    const token = this.requestToken;

    const thread = this.ensureThread();
    const attachPage = options.page ? true : options.attachPage !== false && this.pageContext;
    const page = attachPage ? options.page || this.getPage() : null;
    const pageBlock = page && page.text ? buildPageContextBlock(page) : '';

    appendMessage(thread, {
      role: 'user',
      content,
      pageTitle: pageBlock ? page.title : '',
      attachments
    });
    this.trimThreads();
    this.renderThread();
    this.persistSoon();

    // 跨标签页正文：发送时实时读取（权限已在 submitComposer / 完全授权模式放行）
    let contextBlock = pageBlock;
    const tabItems = attachments.filter((item) => item && item.kind === 'tab');
    if (tabItems.length) {
      const failures = [];
      for (const tab of tabItems) {
        const response = await this.readTabContent(tab.tabId);
        if (token !== this.requestToken) {
          // 读取期间用户已停止 / 切换：放弃本次请求
          this.busy = false;
          this.setStreamingUI(false);
          return;
        }
        if (response && response.ok && response.page && response.page.text) {
          contextBlock += (contextBlock ? '\n\n' : '') + buildTabContextBlock(response.page);
        } else {
          failures.push(truncateTitle(tab.title || urlHost(tab.url), 12));
        }
      }
      if (failures.length) {
        this.showNotice({ message: '以下标签页未能读取正文：' + failures.join('、') + '（可能已关闭或为受限页面）' });
      }
    }

    this.lastPageBlock = contextBlock;
    void this.startStream(thread, { pageBlock: contextBlock, token });
  }

  /** 请求后台读取指定标签页正文 */
  readTabContent(tabId) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { type: MSG.READ_TAB, payload: { tabId, maxChars: LIMITS.MAX_PAGE_CHARS } },
          (data) => {
            const error = chrome.runtime.lastError;
            if (error) resolve({ ok: false, error: error.message });
            else resolve(data || { ok: false, error: '没有收到标签页内容' });
          }
        );
      } catch (error) {
        resolve({ ok: false, error: error && error.message ? error.message : String(error) });
      }
    });
  }

  async ensureConfig() {
    try {
      const response = await new Promise((resolve, reject) => {
        try {
          chrome.runtime.sendMessage({ type: MSG.GET_CONFIG }, (data) => {
            const error = chrome.runtime.lastError;
            if (error) reject(new Error(error.message));
            else resolve(data);
          });
        } catch (error) {
          reject(error);
        }
      });
      if (response && response.ok && response.config) {
        this.config = normalizeConfig(response.config);
        if (this.refs && this.refs.modelName) this.updateModelButton();
      }
    } catch {
      // 后台不可达时使用上一次的配置（或默认配置）
    }
    return this.config;
  }

  connectPort() {
    try {
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return null;
      return chrome.runtime.connect({ name: PORT_CHAT });
    } catch {
      return null;
    }
  }

  async startStream(thread, options = {}) {
    const token = options.token;
    try {
      const config = await this.ensureConfig();
      if (typeof token === 'number' && token !== this.requestToken) {
        this.busy = false;
        this.setStreamingUI(false);
        return;
      }
      const pageBlock = typeof options.pageBlock === 'string' ? options.pageBlock : '';

      const messages = composeMessages(thread.messages, {
        systemPrompt: config.systemPrompt,
        pageBlock,
        limit: LIMITS.MAX_HISTORY_MESSAGES
      });

      const assistantMessage = appendMessage(thread, { role: 'assistant', content: '' });
      const node = this.createMessageNode(assistantMessage);
      this.refs.list.appendChild(node.wrap);
      if (node.body) {
        node.body.classList.add('k-thinking');
        node.body.textContent = '思考中…';
      }

      const stream = {
        threadId: thread.id,
        message: assistantMessage,
        wrap: node.wrap,
        bubble: node.bubble,
        body: node.body,
        text: '',
        raf: 0,
        port: null,
        keepAlive: 0,
        finished: false,
        abortTimer: 0,
        stopping: false
      };
      this.stream = stream;
      this.setStreamingUI(true);
      this.autoScroll = true;
      this.scrollToBottom(true);

      const port = this.connectPort();
      if (!port) {
        this.failStream('无法连接扩展后台（扩展可能刚被更新），请刷新页面后重试。');
        return;
      }
      stream.port = port;
      stream.keepAlive = setInterval(() => {
        try {
          port.postMessage({ type: PORT_MSG.PING });
        } catch {
          // 端口已关闭，无需处理
        }
      }, 20000);

      port.onMessage.addListener((message) => this.onPortMessage(stream, message));
      port.onDisconnect.addListener(() => {
        try {
          void chrome.runtime.lastError;
        } catch {
          // 忽略
        }
        if (this.stream === stream && !stream.finished) {
          if (stream.stopping) this.finishStream(stream, { aborted: true });
          else this.failStream('与扩展后台的连接已中断，请重试。');
        }
      });

      try {
        port.postMessage({
          type: PORT_MSG.START,
          payload: {
            messages,
            model: this.currentModel(),
            temperature: config.temperature
          }
        });
      } catch {
        this.failStream('发送请求失败：扩展后台暂不可用，请稍后重试。');
      }
    } catch (error) {
      this.failStream('请求准备失败：' + (error && error.message ? error.message : '未知错误'));
    }
  }

  onPortMessage(stream, message) {
    if (!message || typeof message !== 'object') return;
    if (this.stream !== stream) return;

    if (message.type === PORT_MSG.DELTA) {
      const delta = typeof message.text === 'string' ? message.text : '';
      if (!delta) return;
      stream.text += delta;
      stream.message.content = stream.text;
      this.scheduleStreamPaint(stream);
      return;
    }
    if (message.type === PORT_MSG.DONE) {
      this.finishStream(stream, { aborted: !!message.aborted });
      return;
    }
    if (message.type === PORT_MSG.ERROR) {
      this.failStream(typeof message.message === 'string' ? message.message : '请求失败');
    }
  }

  scheduleStreamPaint(stream) {
    if (stream.raf) return;
    stream.raf = requestAnimationFrame(() => {
      stream.raf = 0;
      if (this.stream !== stream) return;
      this.paintAssistant(stream, true);
    });
  }

  paintAssistant(stream, streaming) {
    if (!stream || !stream.body) return;
    const nearBottom = this.isNearBottom() || this.autoScroll;
    stream.body.classList.remove('k-thinking');
    stream.body.textContent = '';
    stream.body.appendChild(renderMarkdown(stream.text || '', { copyRoot: this.shadow }));
    stream.body.classList.toggle('k-cursor', !!streaming);
    if (nearBottom) this.scrollToBottom(true);
  }

  disconnectPort(stream) {
    if (!stream) return;
    if (stream.keepAlive) {
      clearInterval(stream.keepAlive);
      stream.keepAlive = 0;
    }
    if (!stream.port) return;
    try {
      stream.port.disconnect();
    } catch {
      // 忽略
    }
    stream.port = null;
  }

  finishStream(stream, options = {}) {
    if (!stream || stream.finished) return;
    stream.finished = true;
    if (stream.abortTimer) {
      clearTimeout(stream.abortTimer);
      stream.abortTimer = 0;
    }
    if (stream.raf) {
      cancelAnimationFrame(stream.raf);
      stream.raf = 0;
    }
    if (this.stream === stream) this.stream = null;

    const hasText = !!String(stream.text || '').trim();
    if (!hasText) {
      this.removeMessage(stream.threadId, stream.message.id);
      if (stream.wrap && stream.wrap.parentNode) stream.wrap.parentNode.removeChild(stream.wrap);
      if (!options.aborted) {
        this.showNotice({
          message: '模型没有返回任何内容，请重试或检查模型名称。',
          actionLabel: '重试',
          onAction: () => this.retryLast()
        });
      }
    } else {
      this.paintAssistant(stream, false);
      if (options.aborted) {
        const note = document.createElement('div');
        note.className = 'k-msg-note';
        note.textContent = '已停止生成';
        stream.wrap.appendChild(note);
      }
    }

    this.disconnectPort(stream);
    this.busy = false;
    this.setStreamingUI(false);
    this.trimThreads();
    this.persistSoon();
    this.renderThreadList();
  }

  failStream(message) {
    const stream = this.stream;
    if (!stream || stream.finished) {
      this.busy = false;
      this.setStreamingUI(false);
      if (message) {
        this.showNotice({ message, actionLabel: '重试', onAction: () => this.retryLast() });
      }
      return;
    }
    stream.finished = true;
    if (stream.abortTimer) {
      clearTimeout(stream.abortTimer);
      stream.abortTimer = 0;
    }
    if (stream.raf) {
      cancelAnimationFrame(stream.raf);
      stream.raf = 0;
    }
    this.stream = null;

    const hasText = !!String(stream.text || '').trim();
    if (hasText) {
      this.paintAssistant(stream, false);
    } else {
      this.removeMessage(stream.threadId, stream.message.id);
      if (stream.wrap && stream.wrap.parentNode) stream.wrap.parentNode.removeChild(stream.wrap);
    }

    this.disconnectPort(stream);
    this.busy = false;
    this.setStreamingUI(false);
    this.trimThreads();
    this.persistSoon();
    this.renderThreadList();

    this.showNotice({
      message,
      actionLabel: '重试',
      onAction: () => this.retryLast(),
      secondaryLabel: 'settings'
    });
  }

  /** 用户点击停止按钮或收起面板 / 切换会话时调用 */
  stopStream() {
    const stream = this.stream;
    if (!stream || stream.finished) {
      if (this.busy && !this.stream) {
        this.requestToken += 1;
        this.busy = false;
        this.setStreamingUI(false);
      }
      return;
    }
    stream.stopping = true;
    if (stream.port) {
      try {
        stream.port.postMessage({ type: PORT_MSG.ABORT });
      } catch {
        this.finishStream(stream, { aborted: true });
        return;
      }
    }
    stream.abortTimer = setTimeout(() => {
      if (this.stream === stream) this.finishStream(stream, { aborted: true });
    }, 3000);
  }

  retryLast() {
    if (this.stream || this.busy) return;
    const thread = this.ensureThread();
    const lastUser = [...thread.messages].reverse().find((message) => message.role === 'user');
    if (!lastUser) return;
    this.clearNotice();
    this.busy = true;
    this.setStreamingUI(true);
    this.requestToken += 1;
    void this.startStream(thread, { pageBlock: this.lastPageBlock, token: this.requestToken });
  }

  removeMessage(threadId, messageId) {
    const thread = this.threads.find((item) => item.id === threadId);
    if (!thread || !Array.isArray(thread.messages)) return;
    const index = thread.messages.findIndex((message) => message.id === messageId);
    if (index >= 0) thread.messages.splice(index, 1);
  }

  setStreamingUI(streaming) {
    const { send, stop } = this.refs;
    if (send) send.hidden = !!streaming;
    if (stop) stop.hidden = !streaming;
    if (!streaming) this.updateSendState();
  }

  // -------------------------------------------------------------------------
  // 提示条
  // -------------------------------------------------------------------------

  showNotice(options) {
    const settings = options && typeof options === 'object' ? options : { message: String(options || '') };
    this.refs.noticeText.textContent = settings.message || '';
    const button = this.refs.noticeBtn;
    if (settings.actionLabel) {
      button.hidden = false;
      button.textContent = settings.actionLabel;
      this.noticeAction = typeof settings.onAction === 'function' ? settings.onAction : null;
    } else {
      button.hidden = true;
      this.noticeAction = null;
    }
    if (this.refs.noticeBtnAlt) this.refs.noticeBtnAlt.hidden = settings.secondaryLabel !== 'settings';
    this.refs.notice.hidden = false;
  }

  clearNotice() {
    if (!this.refs.notice) return;
    this.refs.notice.hidden = true;
    if (this.refs.noticeBtnAlt) this.refs.noticeBtnAlt.hidden = true;
    this.noticeAction = null;
  }

  // -------------------------------------------------------------------------
  // 模型选择
  // -------------------------------------------------------------------------

  currentModel() {
    return resolveActiveModel(this.config);
  }

  updateModelButton() {
    const model = this.currentModel();
    if (this.refs.modelName) {
      this.refs.modelName.textContent = model;
      this.refs.modelName.title = model;
    }
    if (this.refs.modelBtn) this.refs.modelBtn.title = '切换模型（当前：' + model + '）';
  }

  visibleModels() {
    return filterModels(mergeModels(this.models, this.config.customModels), this.modelQuery);
  }

  toggleModelMenu() {
    if (this.modelMenuOpen) this.closeModelMenu();
    else this.openModelMenu();
  }

  openModelMenu() {
    if (this.modelMenuOpen) return;
    this.closeTabMenu();
    this.closePermMenu();
    this.modelMenuOpen = true;
    const pop = this.refs.modelPop;
    pop.hidden = false;
    this.refs.modelBtn.setAttribute('aria-expanded', 'true');
    this.refs.modelBtn.classList.add('k-open');
    this.modelQuery = '';
    this.refs.modelSearch.value = '';
    this.renderModelList();
    this.renderModelState();
    void this.loadModels({ silent: this.models.length > 0 });
    requestAnimationFrame(() => {
      try {
        this.refs.modelSearch.focus({ preventScroll: true });
      } catch {
        // 忽略
      }
    });
  }

  closeModelMenu() {
    if (!this.modelMenuOpen) return;
    const active = document.activeElement;
    const focusWasInside = !!active && this.refs.modelPop.contains(active);
    this.modelMenuOpen = false;
    this.refs.modelPop.hidden = true;
    this.refs.modelBtn.setAttribute('aria-expanded', 'false');
    this.refs.modelBtn.classList.remove('k-open');
    if (focusWasInside && !this.collapsed) {
      try {
        this.refs.modelBtn.focus({ preventScroll: true });
      } catch {
        // 忽略
      }
    }
  }

  focusModelItem(index) {
    const items = Array.from(this.refs.modelList.querySelectorAll('.k-model-item'));
    if (!items.length) return;
    const target = items[Math.max(0, Math.min(items.length - 1, index))];
    if (target) target.focus();
  }

  async loadModels(options = {}) {
    const silent = options.silent === true;
    this.modelsToken += 1;
    const token = this.modelsToken;
    if (!silent) {
      this.modelsState = 'loading';
      this.modelsError = '';
      this.renderModelState();
    }

    let response;
    try {
      const config = await this.ensureConfig();
      if (token !== this.modelsToken) return;
      response = await new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage({ type: MSG.LIST_MODELS, payload: { baseUrl: config.baseUrl } }, (data) => {
            const error = chrome.runtime.lastError;
            if (error) resolve({ ok: false, error: '无法连接扩展后台：' + error.message });
            else resolve(data || { ok: false, error: '没有收到模型列表' });
          });
        } catch (error) {
          resolve({ ok: false, error: '无法连接扩展后台：' + (error && error.message ? error.message : error) });
        }
      });
    } catch (error) {
      response = { ok: false, error: '拉取模型列表失败：' + (error && error.message ? error.message : error) };
    }
    if (token !== this.modelsToken) return;

    if (response && response.ok && Array.isArray(response.models)) {
      this.models = response.models;
      this.modelsState = 'ok';
      this.modelsError = '';
      this.modelsFetchedAt = Date.now();
    } else {
      this.modelsState = 'error';
      this.modelsError = (response && (response.error || response.message)) || '拉取模型列表失败';
    }
    this.renderModelList();
    this.renderModelState();
  }

  renderModelList() {
    const list = this.refs.modelList;
    if (!list) return;
    list.textContent = '';

    if (this.config.selectedModel && !this.modelQuery.trim()) {
      const fallback = document.createElement('button');
      fallback.type = 'button';
      fallback.className = 'k-model-item k-model-fallback';
      fallback.setAttribute('role', 'option');
      fallback.setAttribute('aria-selected', 'false');
      fallback.modelId = '';
      const name = document.createElement('span');
      name.className = 'k-model-item-name';
      name.textContent = '跟随默认模型（' + this.config.model + '）';
      fallback.appendChild(name);
      list.appendChild(fallback);
    }

    const current = this.currentModel();
    for (const model of this.visibleModels()) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'k-model-item';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(model.id === current));
      // 模型 id 是不可信接口数据：只作为 JS 属性保存，绝不拼进 innerHTML
      item.modelId = model.id;

      const name = document.createElement('span');
      name.className = 'k-model-item-name';
      name.textContent = model.label || model.id;
      name.title = model.id;
      item.appendChild(name);

      const tags = document.createElement('span');
      tags.className = 'k-model-item-tags';
      if (model.custom) {
        const tag = document.createElement('span');
        tag.className = 'k-model-tag';
        tag.textContent = '自定义';
        tags.appendChild(tag);
      }
      if (model.id === current) {
        tags.appendChild(iconNode('check', 'k-model-check'));
      }
      item.appendChild(tags);
      list.appendChild(item);
    }
  }

  renderModelState() {
    const state = this.refs.modelState;
    if (!state) return;
    state.textContent = '';
    state.hidden = false;

    if (this.modelsState === 'loading') {
      state.textContent = '正在拉取模型列表…';
      return;
    }
    if (this.modelsState === 'error') {
      const text = document.createElement('div');
      text.className = 'k-model-error';
      text.textContent = this.modelsError || '拉取模型列表失败';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'k-model-retry';
      retry.textContent = '重试';
      retry.addEventListener('click', () => void this.loadModels({ silent: false }));
      state.appendChild(text);
      state.appendChild(retry);
      return;
    }
    if (!this.visibleModels().length) {
      state.textContent = this.modelQuery.trim()
        ? '没有匹配的模型，可直接在下方输入模型 ID'
        : '暂无模型列表，可在下方手动输入模型 ID';
      return;
    }
    state.hidden = true;
  }

  selectModel(id, options = {}) {
    const model = typeof id === 'string' ? id.trim() : '';
    const customModels = Array.isArray(options.customModels) ? options.customModels : this.config.customModels;
    this.config = normalizeConfig({ ...this.config, selectedModel: model, customModels });
    this.updateModelButton();
    this.renderModelList();
    this.closeModelMenu();
    this.saveModelSelection(this.config.selectedModel, customModels);
  }

  saveModelSelection(model, customModels) {
    try {
      chrome.runtime.sendMessage(
        { type: MSG.SET_MODEL, payload: { model, customModels } },
        (response) => {
          const error = chrome.runtime.lastError;
          if (error) return;
          if (response && response.ok && response.config) {
            const previous = this.currentModel();
            this.config = normalizeConfig(response.config);
            this.updateModelButton();
            if (this.currentModel() !== previous) {
              this.showNotice({ message: '该模型 ID 已按规范调整：' + this.currentModel() });
            }
          }
        }
      );
    } catch {
      // 忽略：扩展上下文可能已失效
    }
  }

  addCustomModel() {
    const input = this.refs.modelInput;
    if (!input) return;
    const value = (input.value || '').trim();
    if (!value) {
      try {
        input.focus({ preventScroll: true });
      } catch {
        // 忽略
      }
      return;
    }
    if (value.length > LIMITS.MAX_MODEL_ID_CHARS) {
      this.showNotice({ message: '模型 ID 太长（最多 ' + LIMITS.MAX_MODEL_ID_CHARS + ' 个字符）' });
      return;
    }
    const customModels = [value, ...this.config.customModels.filter((id) => id !== value)].slice(0, LIMITS.MAX_CUSTOM_MODELS);
    input.value = '';
    this.selectModel(value, { customModels });
  }

  // -------------------------------------------------------------------------
  // 标签页选择器（@ 菜单）
  // -------------------------------------------------------------------------

  /** 输入框里刚键入 @（行首或空白后）时自动展开菜单 */
  detectAtTrigger() {
    const input = this.refs.input;
    if (!input) return;
    const caret = input.selectionStart || 0;
    const value = input.value;

    if (this.tabMenuOpen && this.atIndex >= 0) {
      if (caret <= this.atIndex || value[this.atIndex] !== '@') {
        this.closeTabMenu();
        return;
      }
      const query = value.slice(this.atIndex + 1, caret);
      if (/[\n\r]/.test(query)) {
        this.closeTabMenu();
        return;
      }
      this.tabQuery = query;
      this.refs.tabSearch.value = query;
      this.renderTabList();
      this.renderTabState();
      return;
    }

    if (!this.tabMenuOpen && caret > 0 && value[caret - 1] === '@') {
      const before = caret >= 2 ? value[caret - 2] : '';
      if (!before || /\s/.test(before)) {
        this.atIndex = caret - 1;
        this.openTabMenu({ focusSearch: false });
      }
    }
  }

  toggleTabMenu() {
    if (this.tabMenuOpen) this.closeTabMenu();
    else {
      this.atIndex = -1;
      this.openTabMenu({ focusSearch: true });
    }
  }

  openTabMenu(options = {}) {
    if (this.tabMenuOpen) return;
    this.closeModelMenu();
    this.closePermMenu();
    this.tabMenuOpen = true;
    this.refs.tabPop.hidden = false;
    this.refs.tabBtn.setAttribute('aria-expanded', 'true');
    this.refs.tabBtn.classList.add('k-open');
    this.tabQuery = '';
    this.refs.tabSearch.value = '';
    this.renderTabList();
    this.renderTabState();
    void this.loadTabs({ silent: this.tabs.length > 0 });
    if (options.focusSearch !== false) {
      requestAnimationFrame(() => {
        try {
          this.refs.tabSearch.focus({ preventScroll: true });
        } catch {
          // 忽略
        }
      });
    }
  }

  closeTabMenu() {
    if (!this.tabMenuOpen) return;
    this.tabMenuOpen = false;
    this.atIndex = -1;
    this.refs.tabPop.hidden = true;
    this.refs.tabBtn.setAttribute('aria-expanded', 'false');
    this.refs.tabBtn.classList.remove('k-open');
  }

  /** 选中 / 取消选中标签页；同时清掉输入框里的 "@查询词" */
  pickTab(tab) {
    if (!tab || typeof tab.id !== 'number') return;
    const existing = this.attachments.find((item) => item.kind === 'tab' && item.tabId === tab.id);
    if (existing) {
      this.attachments = this.attachments.filter((item) => item.id !== existing.id);
      this.renderAttachRow();
      this.updateSendState();
      this.renderTabList();
    } else {
      this.addAttachments([
        {
          kind: 'tab',
          id: makeAttachmentId(),
          tabId: tab.id,
          title: tab.title || '',
          url: tab.url || '',
          favIconUrl: tab.favIconUrl || ''
        }
      ]);
    }

    // 由 @ 触发时：把 "@查询词" 从输入框移除
    const input = this.refs.input;
    if (this.atIndex >= 0 && input) {
      const caret = input.selectionStart || 0;
      const value = input.value;
      if (value[this.atIndex] === '@' && caret > this.atIndex) {
        input.value = value.slice(0, this.atIndex) + value.slice(caret);
        const pos = this.atIndex;
        try {
          input.setSelectionRange(pos, pos);
        } catch {
          // 忽略
        }
        this.autoGrow();
        this.updateSendState();
      }
    }
    this.closeTabMenu();
    try {
      input.focus({ preventScroll: true });
    } catch {
      // 忽略
    }
  }

  visibleTabs() {
    const query = this.tabQuery.trim().toLowerCase();
    if (!query) return this.tabs;
    return this.tabs.filter(
      (tab) =>
        String(tab.title || '').toLowerCase().includes(query) ||
        String(tab.url || '').toLowerCase().includes(query)
    );
  }

  async loadTabs(options = {}) {
    const silent = options.silent === true;
    this.tabsToken += 1;
    const token = this.tabsToken;
    if (!silent) {
      this.tabsState = 'loading';
      this.tabsError = '';
      this.renderTabState();
    }

    const response = await new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: MSG.LIST_TABS }, (data) => {
          const error = chrome.runtime.lastError;
          if (error) resolve({ ok: false, error: '无法连接扩展后台：' + error.message });
          else resolve(data || { ok: false, error: '没有收到标签页列表' });
        });
      } catch (error) {
        resolve({ ok: false, error: '无法连接扩展后台：' + (error && error.message ? error.message : error) });
      }
    });
    if (token !== this.tabsToken) return;

    if (response && response.ok && Array.isArray(response.tabs)) {
      this.tabs = response.tabs;
      this.tabsState = 'ok';
      this.tabsError = '';
    } else {
      this.tabsState = 'error';
      this.tabsError = (response && response.error) || '读取标签页列表失败';
    }
    this.renderTabList();
    this.renderTabState();
  }

  renderTabList() {
    const list = this.refs.tabList;
    if (!list) return;
    list.textContent = '';
    const selected = new Set(
      this.attachments.filter((item) => item.kind === 'tab').map((item) => item.tabId)
    );

    for (const tab of this.visibleTabs()) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'k-tab-item';
      item.setAttribute('role', 'option');
      const isSelected = selected.has(tab.id);
      item.setAttribute('aria-selected', String(isSelected));
      // 标签页数据是不可信外部数据：只作为 JS 属性保存
      item.tabData = tab;

      item.appendChild(this.makeFavicon(tab.favIconUrl));

      const text = document.createElement('span');
      text.className = 'k-tab-item-text';
      const title = document.createElement('span');
      title.className = 'k-tab-item-title';
      title.textContent = tab.title || tab.url;
      title.title = tab.title || tab.url;
      const host = document.createElement('span');
      host.className = 'k-tab-item-host';
      host.textContent = urlHost(tab.url);
      text.appendChild(title);
      text.appendChild(host);
      item.appendChild(text);

      if (tab.current) {
        const tag = document.createElement('span');
        tag.className = 'k-tab-tag';
        tag.textContent = '当前';
        item.appendChild(tag);
      }
      if (isSelected) {
        item.appendChild(iconNode('check', 'k-tab-check'));
      }
      list.appendChild(item);
    }
  }

  renderTabState() {
    const state = this.refs.tabState;
    if (!state) return;
    state.textContent = '';
    state.hidden = false;
    if (this.tabsState === 'loading') {
      state.textContent = '正在读取标签页…';
      return;
    }
    if (this.tabsState === 'error') {
      state.textContent = this.tabsError || '读取标签页列表失败';
      return;
    }
    if (!this.visibleTabs().length) {
      state.textContent = this.tabQuery.trim() ? '没有匹配的标签页' : '当前窗口没有可引用的标签页';
      return;
    }
    state.hidden = true;
  }

  // -------------------------------------------------------------------------
  // 权限模式
  // -------------------------------------------------------------------------

  togglePermMenu() {
    if (this.permMenuOpen) this.closePermMenu();
    else this.openPermMenu();
  }

  openPermMenu() {
    if (this.permMenuOpen) return;
    this.closeModelMenu();
    this.closeTabMenu();
    this.permMenuOpen = true;
    this.refs.permPop.hidden = false;
    this.refs.permBtn.setAttribute('aria-expanded', 'true');
    this.refs.permBtn.classList.add('k-open');
    this.renderPermMenu();
  }

  closePermMenu() {
    if (!this.permMenuOpen) return;
    this.permMenuOpen = false;
    this.refs.permPop.hidden = true;
    this.refs.permBtn.setAttribute('aria-expanded', 'false');
    this.refs.permBtn.classList.remove('k-open');
  }

  renderPermMenu() {
    const items = this.refs.permPop.querySelectorAll('[data-perm]');
    for (const item of items) {
      item.setAttribute('aria-checked', String(item.dataset.perm === this.permissionMode));
      item.dataset.active = String(item.dataset.perm === this.permissionMode);
    }
  }

  setPermissionMode(mode) {
    this.permissionMode = normalizePermissionMode(mode);
    this.updatePermButton();
    this.renderPermMenu();
    this.closePermMenu();
    this.persistUi();
  }

  updatePermButton() {
    const button = this.refs.permBtn;
    if (!button) return;
    const isAuto = this.permissionMode === PERMISSION_MODES.AUTO;
    button.innerHTML = isAuto ? ICONS.shield : ICONS.shieldCheck;
    button.dataset.mode = this.permissionMode;
    button.title = isAuto ? '权限：完全授权（直接读取所选标签页）' : '权限：需要审批（读取其它标签页前先征求同意）';
  }

  // -------------------------------------------------------------------------
  // 页面任务 / 划词动作
  // -------------------------------------------------------------------------

  async runPageTask(kind) {
    this.openPanel();
    this.clearNotice();
    const page = this.getPage();
    if (!page.text) {
      this.showNotice({ message: '没能从当前页面提取到正文，可以尝试选中一段文字后再问。' });
      return;
    }
    const prompt = buildPageTaskPrompt(kind);
    await this.send(prompt, { page });
  }

  /**
   * 划词工具条回调：解释 / 翻译 / 总结直接发送；
   * 「问问 AI」把选中内容作为引用附件放进输入区，等用户补充问题（Kimi 同款交互）。
   */
  handleSelectionAction(action, text) {
    const selected = String(text || '').trim();
    if (!selected) return;
    this.openPanel();
    this.clearNotice();

    if (action === 'ask') {
      this.addAttachments([{ kind: 'quote', id: makeAttachmentId(), text: selected }]);
      try {
        this.refs.input.focus({ preventScroll: true });
      } catch {
        // 忽略
      }
      this.scrollToBottom(true);
      return;
    }

    const prompt = buildSelectionPrompt(action, selected);
    void this.send(prompt, { attachPage: false });
  }

  // -------------------------------------------------------------------------
  // 会话管理
  // -------------------------------------------------------------------------

  trimThreads() {
    this.threads.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (this.threads.length > LIMITS.MAX_THREADS) this.threads.length = LIMITS.MAX_THREADS;
  }

  newThread() {
    this.stopStream();
    this.closeDrawer();
    const thread = createThread();
    this.threads.unshift(thread);
    this.trimThreads();
    this.activeId = thread.id;
    this.renderThread();
    this.renderThreadList();
    this.persistSoon();
    this.persistUi();
    this.clearNotice();
    try {
      this.refs.input.focus({ preventScroll: true });
    } catch {
      // 忽略
    }
  }

  switchThread(threadId) {
    if (!threadId || threadId === this.activeId) {
      this.closeDrawer();
      return;
    }
    this.stopStream();
    this.activeId = threadId;
    this.renderThread();
    this.renderThreadList();
    this.persistSoon();
    this.persistUi();
    this.clearNotice();
    this.closeDrawer();
  }

  deleteThread(threadId) {
    const thread = this.threads.find((item) => item.id === threadId);
    if (!thread) return;
    const preview = truncateTitle(thread.title || '新对话', 18);
    let confirmed = false;
    try {
      confirmed = window.confirm('删除会话「' + preview + '」？此操作不可撤销。');
    } catch {
      this.showNotice({ message: '浏览器阻止了确认弹窗，这条会话没有被删除。请在扩展设置里允许弹窗后重试。' });
      return;
    }
    if (!confirmed) return;

    if (threadId === this.activeId) this.stopStream();
    this.threads = this.threads.filter((item) => item.id !== threadId);
    if (!this.threads.length) this.threads = [createThread()];
    if (threadId === this.activeId) this.activeId = this.threads[0].id;
    this.renderThread();
    this.renderThreadList();
    this.persistSoon();
    this.persistUi();
  }

  beginRename(threadId, row) {
    const thread = this.threads.find((item) => item.id === threadId);
    if (!thread || !row) return;
    const titleElement = row.querySelector('.k-thread-title');
    if (!titleElement || row.querySelector('.k-thread-rename')) return;

    const input = document.createElement('input');
    input.className = 'k-thread-rename';
    input.type = 'text';
    input.value = thread.title || '';
    input.maxLength = 60;

    let finished = false;
    const finish = (commit) => {
      if (finished) return;
      finished = true;
      const value = input.value.trim();
      if (input.parentNode) input.parentNode.replaceChild(titleElement, input);
      if (commit && value && value !== thread.title) {
        thread.title = truncateTitle(value, 60);
        this.persistSoon();
      }
      this.renderThreadList();
    };

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        finish(true);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));

    titleElement.parentNode.replaceChild(input, titleElement);
    input.focus();
    input.select();
  }

  renderThreadList() {
    const list = this.refs.drawerList;
    if (!list) return;
    list.textContent = '';
    const sorted = [...this.threads].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    for (const thread of sorted) {
      const row = document.createElement('div');
      row.className = 'k-thread';
      row.dataset.id = thread.id;
      row.dataset.active = String(thread.id === this.activeId);
      row.tabIndex = 0;

      const title = document.createElement('div');
      title.className = 'k-thread-title';
      title.textContent = thread.title || '新对话';

      const sub = document.createElement('div');
      sub.className = 'k-thread-sub';

      const time = document.createElement('span');
      time.textContent = formatRelativeTime(thread.updatedAt);

      const count = document.createElement('span');
      count.textContent = String(thread.messages ? thread.messages.length : 0) + ' 条';

      const actions = document.createElement('span');
      actions.className = 'k-thread-actions';

      const rename = document.createElement('button');
      rename.type = 'button';
      rename.className = 'k-thread-action';
      rename.dataset.action = 'rename-thread';
      rename.textContent = '重命名';

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'k-thread-action';
      remove.dataset.action = 'delete-thread';
      remove.textContent = '删除';

      actions.appendChild(rename);
      actions.appendChild(remove);
      sub.appendChild(time);
      sub.appendChild(count);
      sub.appendChild(actions);

      row.appendChild(title);
      row.appendChild(sub);

      row.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          this.switchThread(thread.id);
        }
      });

      list.appendChild(row);
    }
  }

  openDrawer() {
    this.closeModelMenu();
    this.closeTabMenu();
    this.closePermMenu();
    this.renderThreadList();
    const drawer = this.refs.drawer;
    drawer.hidden = false;
    requestAnimationFrame(() => {
      drawer.dataset.open = 'true';
    });
  }

  closeDrawer() {
    const drawer = this.refs.drawer;
    if (!drawer || drawer.hidden) return;
    drawer.dataset.open = 'false';
    setTimeout(() => {
      if (drawer.dataset.open !== 'true') drawer.hidden = true;
    }, 240);
  }

  openOptions() {
    try {
      chrome.runtime.sendMessage({ type: MSG.OPEN_OPTIONS }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      this.showNotice({ message: '无法打开设置页：请在扩展管理页点击「扩展选项」。' });
    }
  }

  // -------------------------------------------------------------------------
  // 持久化
  // -------------------------------------------------------------------------

  persistSoon() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = 0;
      this.flushPersist();
    }, 400);
  }

  flushPersist() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = 0;
    }
    if (this.storageBroken) return;
    saveThreads(this.threads)
      .then((result) => {
        if (result && result.ok === false) this.reportStorageFailure();
      })
      .catch(() => this.reportStorageFailure());
  }

  reportStorageFailure() {
    if (this.storageWarned) return;
    this.storageWarned = true;
    this.showNotice({
      message: '历史保存失败：浏览器本地存储不可用或已满，本次对话刷新后会丢失。'
    });
  }

  persistUi() {
    saveUiState({
      collapsed: this.collapsed,
      activeThreadId: this.activeId,
      theme: this.theme,
      pageContext: this.pageContext,
      permissionMode: this.permissionMode
    }).catch(() => {});
  }

  destroy() {
    this.stopStream();
    if (this.outsideHandler) {
      document.removeEventListener('mousedown', this.outsideHandler, true);
      this.outsideHandler = null;
    }
    if (this.configChangeHandler) {
      try {
        chrome.storage.onChanged.removeListener(this.configChangeHandler);
      } catch {
        // 忽略
      }
      this.configChangeHandler = null;
    }
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = 0;
    }
    try {
      this.flushPersist();
    } catch {
      // 忽略
    }
    if (this.container && this.container.parentNode) this.container.parentNode.removeChild(this.container);
    this.container = null;
    this.root = null;
    this.mounted = false;
  }
}