// AI 侧边栏 —— 后台 Service Worker
//
// 职责：
// 1. 持有模型配置（chrome.storage.local），提供 getConfig / testConnection / listModels / setModel 接口；
// 2. 代理跨域聊天请求：页面上下文拿不到 CORS 豁免，统一在这里 fetch 并把 SSE 增量
//    通过 chrome.runtime.connect 的 Port 回传给内容脚本；
// 3. 代理 GET {baseUrl}/models 模型发现请求，结果缓存到 storage 供面板秒开；
// 4. 路由工具栏点击与 Alt+K 快捷键到当前标签页的内容脚本。
//
// 注意：Service Worker 随时可能被挂起，因此状态一律放 storage，内存里只做缓存。

import {
  CONFIG_KEY,
  DEFAULT_CONFIG,
  LIMITS,
  MODELS_CACHE_KEY,
  buildChatEndpoint,
  isValidBaseUrl,
  normalizeBaseUrl,
  normalizeConfig
} from './src/shared/config.js';
import { buildModelsEndpoint, parseModels } from './src/shared/models.js';
import { createSseParser } from './src/shared/sse.js';
import { MSG, PORT_CHAT, PORT_MSG } from './src/shared/messages.js';

/** 连接测试的超时时间 */
const TEST_TIMEOUT_MS = 20000;
/** 拉取模型列表（GET /models）的超时时间 */
const MODELS_TIMEOUT_MS = 20000;

/** 配置内存缓存（storage.onChanged 时失效） */
let configCache = null;

// ---------------------------------------------------------------------------
// 存储读写（全部做防御式处理：Service Worker 里 chrome.* 也可能抛错）
// ---------------------------------------------------------------------------

function storageGet(keys) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(keys, (data) => {
        // 必须读取 lastError 以消费掉它，否则控制台会出现未检查错误
        const error = chrome.runtime.lastError;
        resolve(error || !data ? {} : data);
      });
    } catch {
      resolve({});
    }
  });
}

function storageSet(items) {
  return new Promise((resolve) => {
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

/** 读取并规范化配置 */
async function readConfig(force = false) {
  if (!force && configCache) return configCache;
  const data = await storageGet(CONFIG_KEY);
  configCache = normalizeConfig(data[CONFIG_KEY]);
  return configCache;
}

try {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes && changes[CONFIG_KEY]) configCache = null;
  });
} catch {
  // 忽略：极端情况下 storage API 不可用，配置缓存会在下次读取时刷新
}

// ---------------------------------------------------------------------------
// 错误描述：把网络 / HTTP / 解析错误翻译成用户能看懂的中文
// ---------------------------------------------------------------------------

function shorten(text, max = 300) {
  const value = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return value.length > max ? value.slice(0, max) + '…' : value;
}

function describeStatus(status) {
  if (status === 400) return '请求参数不合法（HTTP 400），请检查模型名是否正确';
  if (status === 401) return '鉴权失败（HTTP 401），请检查 API Key';
  if (status === 403) return '无权限访问（HTTP 403），请检查 API Key 的权限或余额';
  if (status === 404) return '接口不存在（HTTP 404），请检查基础地址是否包含 /v1';
  if (status === 429) return '请求过于频繁或额度不足（HTTP 429）';
  if (status >= 500) return '模型服务异常（HTTP ' + status + '）';
  return '请求失败（HTTP ' + status + '）';
}

function describeError(error) {
  if (!error) return '未知错误';
  if (error.name === 'AbortError') return '请求已中止';
  const message = error.message || String(error);
  if (/Failed to fetch|NetworkError|fetch failed/i.test(message)) {
    return '网络请求失败：无法连接接口地址（可能是地址不可达、被网络策略拦截，或证书不受信任）';
  }
  if (/The operation was aborted/i.test(message)) return '请求已中止';
  return message;
}

// ---------------------------------------------------------------------------
// 聊天流：一个 Port 对应一次请求
// ---------------------------------------------------------------------------

function safePost(port, message) {
  try {
    port.postMessage(message);
    return true;
  } catch {
    return false;
  }
}

function abortState(state, reason) {
  if (!state) return;
  state.aborted = true;
  state.abortReason = reason || 'aborted';
  if (state.controller) {
    try {
      state.controller.abort();
    } catch {
      // 忽略
    }
    state.controller = null;
  }
  if (state.reader) {
    try {
      state.reader.cancel().catch(() => {});
    } catch {
      // 忽略
    }
    state.reader = null;
  }
}

async function handleStart(port, state, payload) {
  abortState(state, 'superseded');
  state.aborted = false;
  state.abortReason = '';

  const controller = new AbortController();
  state.controller = controller;

  try {
    const config = await readConfig();
    const messages = Array.isArray(payload && payload.messages) ? payload.messages : [];
    if (!messages.length) {
      safePost(port, { type: PORT_MSG.ERROR, message: '没有可发送的消息内容' });
      return;
    }
    const baseUrl = normalizeBaseUrl((payload && payload.baseUrl) || config.baseUrl);
    if (!isValidBaseUrl(baseUrl)) {
      safePost(port, { type: PORT_MSG.ERROR, message: '接口地址无效，请以 http:// 或 https:// 开头（可在侧边栏"设置"中修改）' });
      return;
    }
    const apiKey = typeof (payload && payload.apiKey) === 'string' && payload.apiKey ? payload.apiKey : config.apiKey;
    const model = (payload && payload.model) || config.model || DEFAULT_CONFIG.model;
    const temperature =
      payload && typeof payload.temperature === 'number' ? payload.temperature : config.temperature;

    const headers = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
    if (apiKey) headers.Authorization = 'Bearer ' + apiKey;

    const body = JSON.stringify({ model, messages, stream: true, temperature });

    let response;
    try {
      response = await fetch(buildChatEndpoint(baseUrl), {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
        credentials: 'omit',
        cache: 'no-store'
      });
    } catch (error) {
      if (state.aborted) {
        safePost(port, { type: PORT_MSG.DONE, aborted: true });
        return;
      }
      safePost(port, { type: PORT_MSG.ERROR, message: describeError(error) });
      return;
    }

    if (!response.ok) {
      let detail = '';
      try {
        detail = shorten(await response.text());
      } catch {
        detail = '';
      }
      safePost(port, {
        type: PORT_MSG.ERROR,
        status: response.status,
        message: describeStatus(response.status) + (detail ? '：' + detail : '')
      });
      return;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    // 少数网关会忽略 stream:true，直接返回一整段 JSON，这里做兼容
    if (!contentType.includes('event-stream') && contentType.includes('json')) {
      const raw = await response.text();
      let text = '';
      try {
        const json = JSON.parse(raw);
        const choice = json && Array.isArray(json.choices) ? json.choices[0] : null;
        const content = choice && choice.message ? choice.message.content : '';
        text = typeof content === 'string' ? content : '';
        if (!text && json && json.error) {
          safePost(port, { type: PORT_MSG.ERROR, message: shorten(JSON.stringify(json.error)) || '服务端返回错误' });
          return;
        }
      } catch {
        safePost(port, { type: PORT_MSG.ERROR, message: '无法解析响应内容：' + shorten(raw) });
        return;
      }
      if (text) safePost(port, { type: PORT_MSG.DELTA, text });
      safePost(port, { type: PORT_MSG.DONE, aborted: false, stats: { deltas: text ? 1 : 0 } });
      return;
    }

    if (!response.body) {
      safePost(port, { type: PORT_MSG.ERROR, message: '响应没有可读取的数据流' });
      return;
    }

    const reader = response.body.getReader();
    state.reader = reader;
    const decoder = new TextDecoder('utf-8');

    // 空闲看门狗：网关把连接挂住时 fetch 不会自己超时，用户会一直盯着空白气泡。
    // 连续 75 秒没收到任何字节就主动中止，并给出可理解的错误。
    let idleTimer = 0;
    const clearIdle = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = 0;
      }
    };
    const bumpIdle = () => {
      clearIdle();
      idleTimer = setTimeout(() => {
        idleTimer = 0;
        state.abortReason = 'idle-timeout';
        try {
          state.controller && state.controller.abort();
        } catch {
          // 忽略
        }
      }, 75000);
    };
    bumpIdle();

    const parser = createSseParser({
      onDelta: (text) => {
        safePost(port, { type: PORT_MSG.DELTA, text });
      },
      onError: (message) => {
        safePost(port, { type: PORT_MSG.ERROR, message: '模型返回错误：' + message });
      }
    });

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (state.aborted) break;
        bumpIdle();
        parser.push(decoder.decode(value, { stream: true }));
      }
      if (!state.aborted) {
        parser.push(decoder.decode());
        parser.flush();
        safePost(port, { type: PORT_MSG.DONE, aborted: false, stats: parser.stats });
      } else {
        safePost(port, { type: PORT_MSG.DONE, aborted: true });
      }
    } catch (error) {
      if (state.abortReason === 'idle-timeout') {
        safePost(port, {
          type: PORT_MSG.ERROR,
          message: '模型响应超时：75 秒内没有收到任何数据，请检查网络或接口地址后重试。'
        });
      } else if (state.aborted) {
        safePost(port, { type: PORT_MSG.DONE, aborted: true });
      } else {
        safePost(port, { type: PORT_MSG.ERROR, message: describeError(error) });
      }
    } finally {
      clearIdle();
      state.reader = null;
      try {
        reader.releaseLock();
      } catch {
        // 忽略
      }
    }
  } catch (error) {
    safePost(port, { type: PORT_MSG.ERROR, message: describeError(error) });
  } finally {
    if (state.controller === controller) state.controller = null;
  }
}

try {
  chrome.runtime.onConnect.addListener((port) => {
    if (!port || port.name !== PORT_CHAT) return;

    const state = {
      controller: null,
      reader: null,
      aborted: false,
      abortReason: ''
    };

    port.onDisconnect.addListener(() => {
      // 读取 lastError 以消费"端口在另一端已关闭"的提示
      const error = chrome.runtime.lastError;
      abortState(state, error ? 'disconnected' : 'closed');
    });

    port.onMessage.addListener((message) => {
      if (!message || typeof message !== 'object') return;
      if (message.type === PORT_MSG.START) {
        void handleStart(port, state, message.payload || {});
      } else if (message.type === PORT_MSG.ABORT) {
        abortState(state, 'user');
      }
      // PORT_MSG.PING：内容脚本的保活心跳，收到即重置 Service Worker 空闲计时器，无需响应
    });
  });
} catch {
  // 忽略：onConnect 不可用时扩展基本不可用，但不要抛出未捕获异常
}

// ---------------------------------------------------------------------------
// 连接测试
// ---------------------------------------------------------------------------

async function testConnection(payload) {
  const config = await readConfig();
  const baseUrl = normalizeBaseUrl((payload && payload.baseUrl) || config.baseUrl);
  const apiKey = typeof (payload && payload.apiKey) === 'string' ? payload.apiKey.trim() : config.apiKey;
  const model = (payload && payload.model) || config.model || DEFAULT_CONFIG.model;

  if (!isValidBaseUrl(baseUrl)) {
    return { ok: false, message: '接口地址无效：必须以 http:// 或 https:// 开头，例如 https://api.deepseek.com/v1' };
  }
  if (!model) {
    return { ok: false, message: '请先填写模型名称，例如 deepseek-chat' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // 忽略
    }
  }, TEST_TIMEOUT_MS);

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = 'Bearer ' + apiKey;

  try {
    const response = await fetch(buildChatEndpoint(baseUrl), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: '你好' }],
        stream: false,
        max_tokens: 1,
        temperature: 0
      }),
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store'
    });

    const raw = await response.text();
    if (!response.ok) {
      const detail = shorten(raw);
      return {
        ok: false,
        status: response.status,
        message: describeStatus(response.status) + (detail ? '：' + detail : '')
      };
    }
    let echoed = '';
    try {
      const json = JSON.parse(raw);
      echoed = typeof json.model === 'string' ? json.model : '';
      if (!Array.isArray(json.choices)) {
        return { ok: false, message: '返回内容不是 OpenAI 兼容格式（缺少 choices 字段）：' + shorten(raw) };
      }
    } catch {
      return { ok: false, message: '返回内容不是合法 JSON：' + shorten(raw) };
    }
    return {
      ok: true,
      message: '连接成功' + (echoed ? '（响应模型：' + echoed + '）' : '') + '，接口地址与密钥均可用。'
    };
  } catch (error) {
    if (controller.signal.aborted) {
      return { ok: false, message: '连接超时（20 秒）：请检查接口地址是否可达' };
    }
    return { ok: false, message: describeError(error) };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// 模型发现：GET {baseUrl}/models（OpenAI 兼容）
// ---------------------------------------------------------------------------

/** 把 /models 的常见 HTTP 状态翻译成中文，原始响应体会附在冒号之后 */
function describeModelsStatus(status) {
  if (status === 400) return '请求参数不合法（HTTP 400）';
  if (status === 401) return '鉴权失败（HTTP 401），请检查 API Key';
  if (status === 403) return '无权限访问（HTTP 403）';
  if (status === 404) return '接口不存在（HTTP 404），该服务可能不支持 /models，可手动输入模型 ID';
  if (status === 405) return '接口不允许 GET（HTTP 405），该服务可能不支持 /models，可手动输入模型 ID';
  if (status === 429) return '请求过于频繁或额度不足（HTTP 429）';
  if (status >= 500) return '模型服务异常（HTTP ' + status + '）';
  return '请求失败（HTTP ' + status + '）';
}

/**
 * 拉取模型列表。
 * @returns {Promise<{ok: true, models: Array<{id: string, label: string}>, baseUrl: string}
 *   | {ok: false, error: string, status?: number}>}
 */
async function listModels(payload) {
  const config = await readConfig();
  const baseUrl = normalizeBaseUrl((payload && payload.baseUrl) || config.baseUrl);
  if (!isValidBaseUrl(baseUrl)) {
    return { ok: false, error: '接口地址无效：必须以 http:// 或 https:// 开头（可在设置中修改）' };
  }
  // 空 API Key 也允许请求：本地无鉴权服务（Ollama / LM Studio 等）很常见
  const apiKey = typeof (payload && payload.apiKey) === 'string' && payload.apiKey ? payload.apiKey : config.apiKey;
  const endpoint = buildModelsEndpoint(baseUrl);

  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // 忽略
    }
  }, MODELS_TIMEOUT_MS);

  const headers = { Accept: 'application/json' };
  if (apiKey) headers.Authorization = 'Bearer ' + apiKey;

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers,
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store'
    });

    let raw = '';
    try {
      raw = await response.text();
    } catch {
      raw = '';
    }

    if (!response.ok) {
      const detail = shorten(raw);
      return {
        ok: false,
        status: response.status,
        error: '拉取模型列表失败：' + describeModelsStatus(response.status) + (detail ? '：' + detail : '')
      };
    }

    let json;
    try {
      json = JSON.parse(raw);
    } catch {
      return { ok: false, error: '模型列表不是合法 JSON：' + shorten(raw) };
    }

    const models = parseModels(json);
    if (!models.length) {
      return { ok: false, error: '接口没有返回任何模型（该服务可能不支持 /models，可直接手动输入模型 ID）' };
    }

    // 缓存一份，面板下次打开可以先秒显（baseUrl 变了就不复用）
    await storageSet({ [MODELS_CACHE_KEY]: { baseUrl, at: Date.now(), models } });
    return { ok: true, baseUrl, models };
  } catch (error) {
    if (controller.signal.aborted) {
      return { ok: false, error: '拉取模型列表超时（20 秒）：请检查接口地址是否可达' };
    }
    return { ok: false, error: '拉取模型列表失败：' + describeError(error) };
  } finally {
    clearTimeout(timer);
  }
}

/** 保存面板当前选择的模型（以及自定义模型列表），不碰设置页的默认模型 */
async function setSelectedModel(payload) {
  const config = await readConfig(true);
  const model = payload && typeof payload.model === 'string' ? payload.model : '';
  const customModels = payload && Array.isArray(payload.customModels) ? payload.customModels : config.customModels;
  const next = normalizeConfig({ ...config, selectedModel: model, customModels });
  const ok = await storageSet({ [CONFIG_KEY]: next });
  if (!ok) return { ok: false, error: '保存失败：扩展本地存储不可用，请检查扩展状态' };
  configCache = next;
  return { ok: true, config: next, model: next.selectedModel || next.model };
}

// ---------------------------------------------------------------------------
// 标签页：@ 选择器列表 + 跨标签页正文读取
// ---------------------------------------------------------------------------

/** 列出当前窗口可注入的标签页（当前页置顶） */
async function listTabs(sender) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ currentWindow: true });
  } catch (error) {
    return { ok: false, error: '无法读取标签页列表：' + describeError(error) };
  }
  const currentId = sender && sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : -1;
  const list = (Array.isArray(tabs) ? tabs : [])
    .filter((tab) => tab && typeof tab.id === 'number' && isInjectableUrl(tab.url))
    .map((tab) => ({
      id: tab.id,
      title: typeof tab.title === 'string' && tab.title.trim() ? tab.title.trim() : tab.url,
      url: tab.url,
      favIconUrl: typeof tab.favIconUrl === 'string' ? tab.favIconUrl : '',
      active: !!tab.active,
      current: tab.id === currentId
    }));
  list.sort((a, b) => Number(b.current) - Number(a.current) || Number(b.active) - Number(a.active));
  return { ok: true, tabs: list.slice(0, 50) };
}

/**
 * 注入到目标标签页执行的正文抽取函数。
 * 注意：executeScript 会序列化该函数，函数体必须完全自包含（不能引用外部变量）。
 */
function extractTabText(maxChars) {
  try {
    const candidate = document.querySelector('article, main, [role="main"], .markdown-body, #content');
    const candidateText = candidate ? candidate.innerText || '' : '';
    const root = candidateText.length >= 200 ? candidate : document.body;
    let text = root ? root.innerText || '' : '';
    text = text
      .replace(/\r\n?/g, '\n')
      .replace(/[\t\f\v\u00a0\u200b]+/g, ' ')
      .replace(/ {2,}/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const truncated = text.length > maxChars;
    if (truncated) text = text.slice(0, maxChars);
    return { title: document.title || '', url: location.href, text, truncated };
  } catch {
    return { title: '', url: '', text: '', truncated: false };
  }
}

/** 读取指定标签页的可读正文（需要用户授权 / 权限模式放行） */
async function readTab(payload) {
  const tabId = Number(payload && payload.tabId);
  if (!Number.isInteger(tabId) || tabId < 0) return { ok: false, error: '标签页不存在或已关闭' };

  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return { ok: false, error: '标签页已关闭，无法读取内容' };
  }
  if (!tab || !isInjectableUrl(tab.url)) {
    return { ok: false, error: '该标签页不支持读取（浏览器内置页面）' };
  }

  const requested = Number(payload && payload.maxChars);
  const maxChars = Number.isFinite(requested)
    ? Math.min(20000, Math.max(200, Math.floor(requested)))
    : LIMITS.MAX_PAGE_CHARS;

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: extractTabText,
      args: [maxChars]
    });
    const page = results && results[0] ? results[0].result : null;
    if (!page || typeof page.text !== 'string') {
      return { ok: false, error: '未能从该标签页读取到内容' };
    }
    return {
      ok: true,
      page: {
        title: page.title || tab.title || '',
        url: tab.url || page.url || '',
        text: page.text,
        truncated: !!page.truncated
      }
    };
  } catch (error) {
    return { ok: false, error: '读取标签页失败：' + describeError(error) };
  }
}

// ---------------------------------------------------------------------------
// 一次性消息路由
// ---------------------------------------------------------------------------

try {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return false;

    if (message.type === MSG.GET_CONFIG) {
      readConfig(true)
        .then((config) => sendResponse({ ok: true, config }))
        .catch(() => sendResponse({ ok: false, config: normalizeConfig(DEFAULT_CONFIG) }));
      return true; // 异步响应
    }

    if (message.type === MSG.TEST_CONNECTION) {
      testConnection(message.payload || {})
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, message: describeError(error) }));
      return true;
    }

    if (message.type === MSG.LIST_MODELS) {
      listModels(message.payload || {})
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: '拉取模型列表失败：' + describeError(error) }));
      return true;
    }

    if (message.type === MSG.SET_MODEL) {
      setSelectedModel(message.payload || {})
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: '保存模型选择失败：' + describeError(error) }));
      return true;
    }

    if (message.type === MSG.LIST_TABS) {
      listTabs(sender)
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: '读取标签页列表失败：' + describeError(error) }));
      return true;
    }

    if (message.type === MSG.READ_TAB) {
      readTab(message.payload || {})
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: '读取标签页失败：' + describeError(error) }));
      return true;
    }

    if (message.type === MSG.OPEN_OPTIONS) {
      void openOptionsPage();
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
} catch {
  // 忽略
}

async function openOptionsPage() {
  try {
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage(() => {
        void chrome.runtime.lastError;
      });
      return;
    }
  } catch {
    // 退回手动打开
  }
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
  } catch {
    // 忽略
  }
}

// ---------------------------------------------------------------------------
// 工具栏按钮 / 快捷键 → 切换当前标签页的侧边栏
// ---------------------------------------------------------------------------

function isInjectableUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  return /^(https?|file):/i.test(url);
}

function sendToTab(tabId, message) {
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, message, () => {
        const error = chrome.runtime.lastError;
        resolve(!error);
      });
    } catch {
      resolve(false);
    }
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function togglePanel(tab) {
  if (!tab || typeof tab.id !== 'number' || tab.id < 0) return;
  if (!isInjectableUrl(tab.url)) return;

  if (await sendToTab(tab.id, { type: MSG.TOGGLE_PANEL })) return;

  // 内容脚本未就绪（刚安装 / 扩展刚更新 / 页面在扩展安装前就已打开）：补注入一次。
  // content.js 还要动态 import 整个 ES Module 图，固定等 150ms 不可靠；改为等 ACK，最多 4 秒。
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await delay(200);
      if (await sendToTab(tab.id, { type: MSG.TOGGLE_PANEL })) return;
    }
  } catch {
    // 受限页面（浏览器内置页、扩展商店等）无法注入，静默忽略
  }
}

async function toggleActiveTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs && tabs.length) await togglePanel(tabs[0]);
  } catch {
    // 忽略
  }
}

try {
  chrome.action.onClicked.addListener((tab) => {
    void togglePanel(tab);
  });
} catch {
  // 忽略
}

try {
  chrome.commands.onCommand.addListener((command) => {
    if (command === 'toggle-panel') void toggleActiveTab();
  });
} catch {
  // 忽略
}

// ---------------------------------------------------------------------------
// 安装初始化：写入默认配置；首次安装时打开选项页引导填写 API Key
// ---------------------------------------------------------------------------

try {
  chrome.runtime.onInstalled.addListener(async (details) => {
    const data = await storageGet(CONFIG_KEY);
    if (!data[CONFIG_KEY]) {
      await storageSet({ [CONFIG_KEY]: normalizeConfig(DEFAULT_CONFIG) });
    }
    if (details && details.reason === 'install') {
      await openOptionsPage();
    }
  });
} catch {
  // 忽略
}
