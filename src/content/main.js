// 内容脚本主入口（ES Module）：建立 Shadow DOM 宿主，挂载侧边栏与划词气泡，
// 并接收后台发来的"切换面板"消息。
//
// 设计要点：
// - 只向页面追加一个宿主元素，其余 UI 全在 Shadow DOM 内；
// - 页面 DOM 结构不做任何其它改动（不改 class、不插全局样式）；
// - 任何异常都不会冒泡到页面：统一在这里捕获并只打一条警告。

import { MSG } from '../shared/messages.js';
import { SelectionBubble } from './selection.js';
import { Sidebar } from './ui.js';

const HOST_ID = 'ai-sidebar-host';
const BOOT_FLAG = '__aiSidebarBooted';

function warn(error, prefix) {
  try {
    const message = error && error.message ? error.message : String(error);
    console.warn('[AI 侧边栏] ' + (prefix || '运行异常') + '：' + message);
  } catch {
    // 忽略
  }
}

/** 清理上一次残留的实例（例如后台补注入 content.js 时） */
function teardownPrevious() {
  const previous = window.__aiSidebar;
  if (previous) {
    try {
      if (previous.bubble && typeof previous.bubble.destroy === 'function') previous.bubble.destroy();
    } catch (error) {
      warn(error, '清理划词气泡失败');
    }
    try {
      if (previous.sidebar && typeof previous.sidebar.destroy === 'function') previous.sidebar.destroy();
    } catch (error) {
      warn(error, '清理侧边栏失败');
    }
    window.__aiSidebar = null;
  }
  try {
    const stale = document.getElementById(HOST_ID);
    if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
  } catch {
    // 忽略
  }
}

/**
 * 启动侧边栏。返回 Sidebar 实例（失败返回 null，绝不抛出）。
 */
export async function boot() {
  if (window[BOOT_FLAG]) return window.__aiSidebar ? window.__aiSidebar.sidebar : null;
  window[BOOT_FLAG] = true;

  try {
    const mountPoint = document.body || document.documentElement;
    if (!mountPoint) {
      // 极少数页面在 document_idle 时还没有任何可挂载的节点
      window[BOOT_FLAG] = false;
      return null;
    }

    teardownPrevious();

    const host = document.createElement('div');
    host.id = HOST_ID;
    // 宿主自身不参与页面布局：0 尺寸、固定定位、保留高层级
    host.style.cssText =
      'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; overflow: visible; z-index: 2147483647;';
    mountPoint.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });

    const sidebar = new Sidebar(host, shadow);
    await sidebar.mount();

    const bubble = new SelectionBubble(sidebar.root || shadow, host, (action, text) => {
      try {
        sidebar.handleSelectionAction(action, text);
      } catch (error) {
        warn(error, '划词操作失败');
      }
    });
    bubble.mount();

    window.__aiSidebar = { sidebar, bubble };

    try {
      chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (!message || typeof message.type !== 'string') return false;
        if (message.type === MSG.TOGGLE_PANEL) {
          sidebar.toggle();
          if (typeof sendResponse === 'function') sendResponse({ ok: true });
          return false;
        }
        if (message.type === MSG.OPEN_PANEL) {
          sidebar.openPanel();
          if (typeof sendResponse === 'function') sendResponse({ ok: true });
          return false;
        }
        return false;
      });
    } catch (error) {
      warn(error, '注册消息监听失败');
    }

    return sidebar;
  } catch (error) {
    window[BOOT_FLAG] = false;
    try {
      const stale = document.getElementById(HOST_ID);
      if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
    } catch {
      // 忽略
    }
    warn(error, '侧边栏初始化失败');
    return null;
  }
}
