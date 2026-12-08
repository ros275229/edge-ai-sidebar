// 划词工具条：选中 8~3000 字后，在选区附近浮出「解释 / 翻译 / 总结 | 问问 AI」。
// 视觉参考 Kimi 浏览器插件：白色圆角胶囊 + 线性图标 + 分隔线 + 品牌色主按钮。
// 气泡节点同样放在侧边栏的 Shadow DOM 内，绝不碰页面结构。

import { LIMITS } from '../shared/config.js';
import { SELECTION_ACTIONS } from '../shared/prompts.js';
import { ICONS, iconNode } from './icons.js';

const ACTIONS = ['explain', 'translate', 'summarize'];

/** 判断节点是否位于我们自己的 Shadow DOM 内 */
function isInOurShadow(node, host) {
  try {
    if (!node) return false;
    const root = typeof node.getRootNode === 'function' ? node.getRootNode() : null;
    if (root && root.host) return root.host === host;
    return node === host;
  } catch {
    return false;
  }
}

/**
 * 判断一个事件是否来自我们自己的 UI。
 * 关键：document 上的监听器看到的是**重定向后**的 target（= Shadow 宿主），
 * 单看 event.target 永远认不出"这是气泡自己的按钮"，所以必须走 composedPath()。
 */
function isEventFromOurUi(event, host) {
  try {
    if (!event) return false;
    if (typeof event.composedPath === 'function') {
      const path = event.composedPath() || [];
      for (const node of path) {
        if (node === host) return true;
        if (node === document || node === window) break;
      }
      return false;
    }
    return isInOurShadow(event.target, host);
  } catch {
    return false;
  }
}

/** 判断节点是否位于可编辑区域（输入框 / 文本域 / contenteditable） */
function isEditableTarget(node) {
  try {
    let element = node;
    if (!element) return false;
    if (element.nodeType !== 1) element = element.parentElement;
    if (!element || typeof element.closest !== 'function') return false;
    const editable = element.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
    return !!editable;
  } catch {
    return false;
  }
}

export class SelectionBubble {
  /**
   * @param {HTMLElement} container 气泡挂载点（必须是 .k-root，才能继承主题变量并按视口坐标定位）
   * @param {HTMLElement} host Shadow 宿主元素（用于判断事件是否来自我们自己的 UI）
   * @param {(action: string, text: string) => void} onAction
   */
  constructor(container, host, onAction) {
    this.container = container;
    this.host = host;
    this.onAction = onAction;
    this.element = null;
    this.text = '';
    this.selectionTimer = 0;
    this.bound = {
      mouseUp: (event) => this.handleMouseUp(event),
      selectionChange: () => this.scheduleSelectionCheck(),
      scroll: () => this.hide(),
      mouseDown: (event) => this.handleMouseDown(event),
      resize: () => this.hide(),
      keyDown: (event) => {
        if (event.key === 'Escape') this.hide();
      }
    };
  }

  mount() {
    if (this.element) return;
    const bar = document.createElement('div');
    bar.className = 'k-bubble-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '选中文本操作');

    for (const action of ACTIONS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'k-bubble-btn';
      button.dataset.selectionAction = action;
      button.appendChild(iconNode(action));
      const label = document.createElement('span');
      label.textContent = (SELECTION_ACTIONS[action] || {}).label || action;
      button.appendChild(label);
      bar.appendChild(button);
    }

    const separator = document.createElement('span');
    separator.className = 'k-bubble-sep';
    separator.setAttribute('aria-hidden', 'true');
    bar.appendChild(separator);

    // 主操作：问问 AI（品牌色 + 星形 logo，参考 Kimi）
    const ask = document.createElement('button');
    ask.type = 'button';
    ask.className = 'k-bubble-btn k-bubble-ask';
    ask.dataset.selectionAction = 'ask';
    const logo = document.createElement('span');
    logo.className = 'k-bubble-ask-logo';
    logo.innerHTML = ICONS.spark;
    ask.appendChild(logo);
    const askLabel = document.createElement('span');
    askLabel.textContent = (SELECTION_ACTIONS.ask || {}).label || '问问 AI';
    ask.appendChild(askLabel);
    bar.appendChild(ask);

    bar.addEventListener('mousedown', (event) => {
      // 阻止默认行为，避免点击时选区被清空导致气泡提前消失
      event.preventDefault();
      event.stopPropagation();
    });

    bar.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const button = event.target && event.target.closest ? event.target.closest('[data-selection-action]') : null;
      if (!button) return;
      const action = button.dataset.selectionAction;
      const text = this.text;
      this.hide();
      if (typeof this.onAction === 'function') this.onAction(action, text);
    });

    this.container.appendChild(bar);
    this.element = bar;
    this.bindDocumentEvents();
  }

  bindDocumentEvents() {
    const { mouseUp, selectionChange, scroll, mouseDown, resize, keyDown } = this.bound;
    document.addEventListener('mouseup', mouseUp, true);
    document.addEventListener('selectionchange', selectionChange);
    document.addEventListener('scroll', scroll, true);
    document.addEventListener('mousedown', mouseDown, true);
    document.addEventListener('keydown', keyDown, true);
    window.addEventListener('resize', resize);
  }

  unbindDocumentEvents() {
    const { mouseUp, selectionChange, scroll, mouseDown, resize, keyDown } = this.bound;
    document.removeEventListener('mouseup', mouseUp, true);
    document.removeEventListener('selectionchange', selectionChange);
    document.removeEventListener('scroll', scroll, true);
    document.removeEventListener('mousedown', mouseDown, true);
    document.removeEventListener('keydown', keyDown, true);
    window.removeEventListener('resize', resize);
  }

  handleMouseDown(event) {
    if (isEventFromOurUi(event, this.host)) return;
    this.hide();
  }

  handleMouseUp(event) {
    if (isEventFromOurUi(event, this.host)) return;
    // 等待浏览器把选区更新完
    setTimeout(() => this.checkSelection(), 10);
  }

  scheduleSelectionCheck() {
    if (this.selectionTimer) clearTimeout(this.selectionTimer);
    this.selectionTimer = setTimeout(() => {
      this.selectionTimer = 0;
      this.checkSelection();
    }, 180);
  }

  /** 当前选区是否值得展示气泡；返回 { text, rect } 或 null */
  readSelection() {
    let selection;
    try {
      selection = window.getSelection();
    } catch {
      return null;
    }
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;

    const text = String(selection.toString() || '').trim();
    if (text.length < LIMITS.MIN_SELECTION_CHARS || text.length > LIMITS.MAX_SELECTION_CHARS) return null;

    const range = selection.getRangeAt(0);
    const container = range.commonAncestorContainer;
    if (isInOurShadow(container, this.host)) return null;

    // 选区落在输入框 / 可编辑区域时不弹气泡
    if (isEditableTarget(range.startContainer) || isEditableTarget(range.endContainer)) return null;

    let rect;
    try {
      rect = range.getBoundingClientRect();
    } catch {
      return null;
    }
    if (!rect || (!rect.width && !rect.height)) return null;

    return { text, rect };
  }

  checkSelection() {
    const info = this.readSelection();
    if (!info) {
      this.hide();
      return;
    }
    this.show(info.text, info.rect);
  }

  show(text, rect) {
    if (!this.element) return;
    this.text = text;
    const bar = this.element;
    bar.dataset.visible = 'true';
    // 先放到左上角量尺寸，再按选区位置定位
    bar.style.left = '0px';
    bar.style.top = '0px';

    let barRect;
    try {
      barRect = bar.getBoundingClientRect();
    } catch {
      barRect = { width: 220, height: 32 };
    }
    const width = barRect.width || 220;
    const height = barRect.height || 32;
    const viewportWidth = window.innerWidth || 1024;
    const viewportHeight = window.innerHeight || 768;
    const margin = 8;

    let top = rect.top - height - 8;
    if (top < margin) {
      top = rect.bottom + 8;
      if (top + height > viewportHeight - margin) top = Math.max(margin, rect.top - height - 8);
    }

    let left = rect.left + rect.width / 2 - width / 2;
    left = Math.max(margin, Math.min(viewportWidth - width - margin, left));

    bar.style.left = Math.round(left) + 'px';
    bar.style.top = Math.round(Math.max(margin, top)) + 'px';
  }

  hide() {
    if (!this.element) return;
    if (this.element.dataset.visible !== 'true') return;
    this.element.dataset.visible = 'false';
    // 不在 hide() 里清空 this.text：mousedown 的隐藏发生在 click 之前，
    // 清空会让气泡按钮读到空字符串，整条划词链路直接失效。文本由下一次 show() 覆盖。
  }

  destroy() {
    this.unbindDocumentEvents();
    if (this.selectionTimer) clearTimeout(this.selectionTimer);
    this.selectionTimer = 0;
    if (this.element && this.element.parentNode) this.element.parentNode.removeChild(this.element);
    this.element = null;
    this.text = '';
  }
}
