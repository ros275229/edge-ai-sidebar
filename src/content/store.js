// 会话（线程）存储：chrome.storage.local 持久化 + 数量上限淘汰。
// 注意：本模块只在函数内部访问 chrome，导入时不触碰任何浏览器 API。

import { LIMITS, MODELS_CACHE_KEY, THREADS_KEY, UI_STATE_KEY, normalizePermissionMode } from '../shared/config.js';
import { buildThreadTitle, truncateText } from '../shared/text.js';

/** chrome.storage 是否可用（扩展上下文可能已失效） */
function hasStorage() {
  try {
    return typeof chrome !== 'undefined' && !!chrome && !!chrome.storage && !!chrome.storage.local;
  } catch {
    return false;
  }
}

/** 内存兜底：扩展上下文失效时至少让当前页面还能用 */
const memoryStore = new Map();

/** 最近一次 storage 读取是否失败（失败 ≠ 没有数据，调用方据此避免覆盖已有历史） */
let lastReadFailed = false;

/** 上一次读到的是"读失败"还是"确实没数据" */
export function didStorageReadFail() {
  return lastReadFailed;
}

function storageGet(keys) {
  return new Promise((resolve) => {
    if (!hasStorage()) {
      const result = {};
      const list = Array.isArray(keys) ? keys : [keys];
      for (const key of list) if (memoryStore.has(key)) result[key] = memoryStore.get(key);
      lastReadFailed = false;
      resolve(result);
      return;
    }
    try {
      chrome.storage.local.get(keys, (data) => {
        const error = chrome.runtime.lastError;
        if (error || !data) {
          lastReadFailed = true;
          resolve({});
          return;
        }
        lastReadFailed = false;
        for (const key of Object.keys(data)) memoryStore.set(key, data[key]);
        resolve(data);
      });
    } catch {
      lastReadFailed = true;
      resolve({});
    }
  });
}

function storageSet(items) {
  return new Promise((resolve) => {
    for (const key of Object.keys(items)) memoryStore.set(key, items[key]);
    if (!hasStorage()) {
      resolve(false);
      return;
    }
    try {
      chrome.storage.local.set(items, () => {
        const error = chrome.runtime.lastError;
        resolve(!error);
      });
    } catch {
      resolve(false);
    }
  });
}

/** 生成新会话对象 */
export function createThread(now = Date.now()) {
  const id = 't_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  return { id, title: '新对话', createdAt: now, updatedAt: now, messages: [] };
}

/**
 * 清洗消息附件：只保留合法结构，限制数量与体积。
 * - image：保留压缩后的 dataUrl（超大丢弃，避免撑爆 storage 配额）
 * - file：保留截断后的文本
 * - tab：只保留标题 / 网址 / 图标元数据（正文在发送时实时读取，不落盘）
 */
export function sanitizeAttachments(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  let fileCount = 0;
  let tabCount = 0;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id : createMessageId();
    const name = typeof item.name === 'string' ? item.name.slice(0, 120) : '';
    if (item.kind === 'image') {
      if (fileCount >= LIMITS.MAX_FILE_ATTACHMENTS) continue;
      const dataUrl = typeof item.dataUrl === 'string' ? item.dataUrl : '';
      if (!dataUrl.startsWith('data:image/') || dataUrl.length > 2_000_000) continue;
      result.push({ kind: 'image', id, name: name || '图片', dataUrl });
      fileCount += 1;
    } else if (item.kind === 'file') {
      if (fileCount >= LIMITS.MAX_FILE_ATTACHMENTS) continue;
      const text = typeof item.text === 'string' ? item.text : '';
      if (!text.trim()) continue;
      result.push({ kind: 'file', id, name: name || '文件', text: truncateText(text, LIMITS.MAX_FILE_CHARS).text });
      fileCount += 1;
    } else if (item.kind === 'quote') {
      const text = typeof item.text === 'string' ? item.text : '';
      if (!text.trim()) continue;
      // 引用只保留一条（新的覆盖旧的由 UI 层保证，这里兜底去重）
      if (result.some((existing) => existing.kind === 'quote')) continue;
      result.push({ kind: 'quote', id, text: truncateText(text, LIMITS.MAX_SELECTION_CHARS).text });
    } else if (item.kind === 'tab') {
      if (tabCount >= LIMITS.MAX_TAB_ATTACHMENTS) continue;
      const url = typeof item.url === 'string' ? item.url : '';
      if (!url) continue;
      result.push({
        kind: 'tab',
        id,
        title: typeof item.title === 'string' ? item.title.slice(0, 200) : '',
        url: url.slice(0, 2000),
        favIconUrl: typeof item.favIconUrl === 'string' ? item.favIconUrl.slice(0, 2000) : '',
        tabId: Number.isFinite(Number(item.tabId)) ? Number(item.tabId) : -1
      });
      tabCount += 1;
    }
  }
  return result;
}

/** 会话按最后更新时间倒序，并截断到上限 */
export function normalizeThreads(list, maxThreads = LIMITS.MAX_THREADS) {
  const threads = Array.isArray(list) ? list.filter((item) => item && typeof item === 'object' && typeof item.id === 'string') : [];
  const cleaned = threads.map((thread) => {
    const messages = Array.isArray(thread.messages) ? thread.messages.filter((m) => m && typeof m === 'object' && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant')) : [];
    // 落盘时丢掉"只有占位、没有内容"的助手消息（生成中刷新页面会留下空占位）
    const meaningful = messages.filter((m) => m.role === 'user' || m.content.trim().length > 0);
    const capped = meaningful.slice(-LIMITS.MAX_MESSAGES_PER_THREAD).map((m) => ({
      id: typeof m.id === 'string' ? m.id : createMessageId(),
      role: m.role,
      content: m.content,
      ts: Number.isFinite(Number(m.ts)) ? Number(m.ts) : Date.now(),
      pageTitle: typeof m.pageTitle === 'string' ? m.pageTitle : '',
      attachments: sanitizeAttachments(m.attachments)
    }));
    return {
      id: thread.id,
      title: typeof thread.title === 'string' && thread.title.trim() ? thread.title.trim() : '新对话',
      createdAt: Number.isFinite(Number(thread.createdAt)) ? Number(thread.createdAt) : Date.now(),
      updatedAt: Number.isFinite(Number(thread.updatedAt)) ? Number(thread.updatedAt) : Date.now(),
      messages: capped
    };
  });
  cleaned.sort((a, b) => b.updatedAt - a.updatedAt);
  return cleaned.slice(0, Math.max(1, maxThreads));
}

export function createMessageId() {
  return 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

/**
 * 追加一条消息：更新会话时间，超过 200 条时从最早的消息开始淘汰。
 * @returns {{id: string, role: string, content: string, ts: number, pageTitle?: string}}
 */
export function appendMessage(thread, message) {
  const now = Date.now();
  const entry = {
    id: message.id || createMessageId(),
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: typeof message.content === 'string' ? message.content : '',
    ts: Number(message.ts) || now,
    pageTitle: typeof message.pageTitle === 'string' ? message.pageTitle : '',
    attachments: sanitizeAttachments(message.attachments)
  };
  if (!Array.isArray(thread.messages)) thread.messages = [];
  thread.messages.push(entry);
  if (thread.messages.length > LIMITS.MAX_MESSAGES_PER_THREAD) {
    thread.messages.splice(0, thread.messages.length - LIMITS.MAX_MESSAGES_PER_THREAD);
  }
  thread.updatedAt = now;
  if (entry.role === 'user' && (thread.title === '新对话' || !thread.title)) {
    const fallback = entry.attachments.length
      ? entry.attachments[0].title || entry.attachments[0].name || ''
      : '';
    thread.title = buildThreadTitle(entry.content || fallback);
  }
  return entry;
}

/** 读取全部会话（已规范化、排序、限量） */
export async function loadThreads() {
  const data = await storageGet(THREADS_KEY);
  return normalizeThreads(data[THREADS_KEY]);
}

/**
 * 写入全部会话。
 * @returns {Promise<{ok: boolean, threads: Array}>} ok=false 表示没写进磁盘（配额满 / 上下文失效），调用方要提示用户
 */
export async function saveThreads(threads) {
  const capped = normalizeThreads(threads);
  const ok = await storageSet({ [THREADS_KEY]: capped });
  return { ok: ok !== false, threads: capped };
}

/** 读取界面状态（折叠 / 当前会话 / 主题） */
export async function loadUiState() {
  const data = await storageGet(UI_STATE_KEY);
  const raw = data[UI_STATE_KEY];
  const state = raw && typeof raw === 'object' ? raw : {};
  return {
    collapsed: typeof state.collapsed === 'boolean' ? state.collapsed : true,
    activeThreadId: typeof state.activeThreadId === 'string' ? state.activeThreadId : '',
    theme: state.theme === 'light' || state.theme === 'dark' ? state.theme : 'auto',
    pageContext: typeof state.pageContext === 'boolean' ? state.pageContext : true,
    permissionMode: normalizePermissionMode(state.permissionMode)
  };
}

/** 写入界面状态 */
export async function saveUiState(state) {
  const payload = {
    collapsed: !!state.collapsed,
    activeThreadId: typeof state.activeThreadId === 'string' ? state.activeThreadId : '',
    theme: state.theme === 'light' || state.theme === 'dark' ? state.theme : 'auto',
    pageContext: !!state.pageContext,
    permissionMode: normalizePermissionMode(state.permissionMode)
  };
  await storageSet({ [UI_STATE_KEY]: payload });
  return payload;
}

/**
 * 读取模型列表缓存（由后台在成功 GET /models 后写入）。
 * @returns {Promise<{baseUrl: string, at: number, models: Array<{id: string, label: string}>} | null>}
 */
export async function loadModelsCache() {
  const data = await storageGet(MODELS_CACHE_KEY);
  const raw = data[MODELS_CACHE_KEY];
  if (!raw || typeof raw !== 'object') return null;
  const models = Array.isArray(raw.models)
    ? raw.models
        .filter((model) => model && typeof model === 'object' && typeof model.id === 'string' && model.id.trim())
        .map((model) => {
          const id = model.id.trim();
          const label = typeof model.label === 'string' && model.label.trim() ? model.label.trim() : id;
          return { id, label };
        })
        .slice(0, LIMITS.MAX_MODELS)
    : [];
  return {
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : '',
    at: Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0,
    models
  };
}
