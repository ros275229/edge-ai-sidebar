// 选项页脚本（ES Module）：读取 / 校验 / 保存配置，调用后台做连通性测试与模型列表拉取。

import {
  CONFIG_KEY,
  DEFAULT_CONFIG,
  DEFAULT_SYSTEM_PROMPT,
  MODELS_CACHE_KEY,
  buildChatEndpoint,
  isValidBaseUrl,
  maskApiKey,
  normalizeConfig
} from './src/shared/config.js';
import { buildModelsEndpoint } from './src/shared/models.js';
import { MSG } from './src/shared/messages.js';

const els = {
  form: document.getElementById('form'),
  baseUrl: document.getElementById('baseUrl'),
  baseUrlError: document.getElementById('baseUrlError'),
  apiKey: document.getElementById('apiKey'),
  toggleKey: document.getElementById('toggleKey'),
  keyMask: document.getElementById('keyMask'),
  model: document.getElementById('model'),
  modelError: document.getElementById('modelError'),
  modelOptions: document.getElementById('modelOptions'),
  fetchModelsBtn: document.getElementById('fetchModelsBtn'),
  modelsHint: document.getElementById('modelsHint'),
  selectedModelHint: document.getElementById('selectedModelHint'),
  systemPrompt: document.getElementById('systemPrompt'),
  temperature: document.getElementById('temperature'),
  temperatureValue: document.getElementById('temperatureValue'),
  saveBtn: document.getElementById('saveBtn'),
  testBtn: document.getElementById('testBtn'),
  resetBtn: document.getElementById('resetBtn'),
  status: document.getElementById('status')
};

/** 读取本地配置（回调式，带 lastError 消费） */
function readStoredConfig() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(CONFIG_KEY, (data) => {
        const error = chrome.runtime.lastError;
        if (error || !data) {
          resolve(normalizeConfig(DEFAULT_CONFIG));
          return;
        }
        resolve(normalizeConfig(data[CONFIG_KEY]));
      });
    } catch {
      resolve(normalizeConfig(DEFAULT_CONFIG));
    }
  });
}

/** 写入本地配置，返回是否成功 */
function writeStoredConfig(config) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set({ [CONFIG_KEY]: config }, () => {
        const error = chrome.runtime.lastError;
        resolve(!error);
      });
    } catch {
      resolve(false);
    }
  });
}

function setStatus(text, kind = 'info') {
  els.status.textContent = text;
  els.status.dataset.kind = kind;
}

function setMaskText(apiKey) {
  els.keyMask.textContent = '当前已保存：' + maskApiKey(apiKey);
}

function fillForm(config) {
  els.baseUrl.value = config.baseUrl || '';
  els.apiKey.value = config.apiKey || '';
  els.model.value = config.model || '';
  els.systemPrompt.value = config.systemPrompt || '';
  els.temperature.value = String(config.temperature);
  els.temperatureValue.textContent = String(config.temperature);
  setMaskText(config.apiKey || '');
  updateSelectedModelHint(config);
  clearErrors();
}

/** 面板手动选择的模型不会被这里的保存覆盖，但要明确告诉用户哪边生效 */
function updateSelectedModelHint(config) {
  if (!els.selectedModelHint) return;
  const selected = config && config.selectedModel ? String(config.selectedModel) : '';
  els.selectedModelHint.textContent = selected
    ? '侧边栏面板当前手动选择：' + selected + '（面板选择优先于这里的默认模型）'
    : '侧边栏面板当前：跟随默认模型';
}

/** 把模型列表填进 <datalist>（选项值一律用 DOM API 赋值，绝不拼 HTML） */
function renderModelOptions(models) {
  const list = els.modelOptions;
  if (!list) return;
  list.textContent = '';
  const items = Array.isArray(models) ? models.slice(0, 200) : [];
  for (const model of items) {
    const id = model && typeof model.id === 'string' ? model.id.trim() : typeof model === 'string' ? model.trim() : '';
    if (!id) continue;
    const option = document.createElement('option');
    option.value = id;
    option.label = model && typeof model.label === 'string' && model.label.trim() ? model.label.trim() : id;
    list.appendChild(option);
  }
  if (items.length && els.modelsHint) {
    els.modelsHint.textContent = '已拉取 ' + items.length + ' 个模型（' + new Date().toLocaleTimeString() + '），点输入框可选。';
  }
}

function clearErrors() {
  els.baseUrlError.textContent = '';
  els.modelError.textContent = '';
  els.baseUrl.removeAttribute('aria-invalid');
  els.model.removeAttribute('aria-invalid');
}

/** 读取表单并校验；不合法返回 null */
function collectForm() {
  clearErrors();
  let valid = true;

  const rawBaseUrl = els.baseUrl.value.trim();
  if (!rawBaseUrl) {
    els.baseUrlError.textContent = '请填写接口地址，例如 https://api.deepseek.com/v1';
    els.baseUrl.setAttribute('aria-invalid', 'true');
    valid = false;
  } else if (!isValidBaseUrl(rawBaseUrl)) {
    els.baseUrlError.textContent = '地址无效：必须以 http:// 或 https:// 开头，且不能包含空格';
    els.baseUrl.setAttribute('aria-invalid', 'true');
    valid = false;
  }

  const rawModel = els.model.value.trim();
  if (!rawModel) {
    els.modelError.textContent = '请填写模型名称，例如 deepseek-chat';
    els.model.setAttribute('aria-invalid', 'true');
    valid = false;
  }

  if (!valid) return null;

  const systemPrompt = els.systemPrompt.value.trim() ? els.systemPrompt.value : DEFAULT_SYSTEM_PROMPT;
  return normalizeConfig({
    baseUrl: rawBaseUrl,
    apiKey: els.apiKey.value,
    model: rawModel,
    systemPrompt,
    temperature: els.temperature.value
  });
}

/** 让后台代发一次极小的非流式请求 */
function requestTestConnection(config) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: MSG.TEST_CONNECTION, payload: config }, (response) => {
        const error = chrome.runtime.lastError;
        if (error) {
          resolve({ ok: false, message: '无法连接扩展后台：' + error.message });
          return;
        }
        resolve(response || { ok: false, message: '没有收到测试结果' });
      });
    } catch (error) {
      resolve({ ok: false, message: '无法连接扩展后台：' + (error && error.message ? error.message : error) });
    }
  });
}

/** 让后台代发 GET {baseUrl}/models */
function requestModelList(payload) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: MSG.LIST_MODELS, payload }, (response) => {
        const error = chrome.runtime.lastError;
        if (error) {
          resolve({ ok: false, error: '无法连接扩展后台：' + error.message });
          return;
        }
        resolve(response || { ok: false, error: '没有收到模型列表' });
      });
    } catch (error) {
      resolve({ ok: false, error: '无法连接扩展后台：' + (error && error.message ? error.message : error) });
    }
  });
}

/** 读取模型列表缓存，用于设置页打开时直接预填 datalist */
function readModelsCache() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(MODELS_CACHE_KEY, (data) => {
        const error = chrome.runtime.lastError;
        if (error || !data) {
          resolve(null);
          return;
        }
        const raw = data[MODELS_CACHE_KEY];
        resolve(raw && typeof raw === 'object' ? raw : null);
      });
    } catch {
      resolve(null);
    }
  });
}

function bindEvents() {
  let keyVisible = false;

  els.toggleKey.addEventListener('click', () => {
    keyVisible = !keyVisible;
    els.apiKey.type = keyVisible ? 'text' : 'password';
    els.toggleKey.textContent = keyVisible ? '隐藏' : '显示';
    els.toggleKey.setAttribute('aria-pressed', String(keyVisible));
  });

  els.temperature.addEventListener('input', () => {
    els.temperatureValue.textContent = els.temperature.value;
  });

  els.baseUrl.addEventListener('input', () => {
    if (els.baseUrlError.textContent) {
      els.baseUrlError.textContent = '';
      els.baseUrl.removeAttribute('aria-invalid');
    }
  });

  els.model.addEventListener('input', () => {
    if (els.modelError.textContent) {
      els.modelError.textContent = '';
      els.model.removeAttribute('aria-invalid');
    }
  });

  els.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const config = collectForm();
    if (!config) {
      setStatus('请先修正上面的错误再保存。', 'error');
      return;
    }
    els.saveBtn.disabled = true;
    setStatus('正在保存…', 'info');
    // 关键：只覆盖设置页负责的字段，保留面板已选的模型与自定义模型列表，
    // 否则保存一次默认模型就会把用户在面板里的选择静默抹掉。
    const stored = await readStoredConfig();
    const next = normalizeConfig({
      ...stored,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: config.model,
      systemPrompt: config.systemPrompt,
      temperature: config.temperature
    });
    const ok = await writeStoredConfig(next);
    els.saveBtn.disabled = false;
    if (!ok) {
      setStatus('保存失败：扩展本地存储不可用，请确认扩展未被禁用。', 'error');
      return;
    }
    setMaskText(next.apiKey || '');
    updateSelectedModelHint(next);
    const panelNote = next.selectedModel
      ? '面板当前手动选择的是「' + next.selectedModel + '」，仍以面板选择为准；如需改为默认模型，在面板模型菜单里点「跟随默认模型」。'
      : '已打开的网页无需刷新，下一条消息即使用新配置。';
    setStatus('已保存（' + new Date().toLocaleTimeString() + '）。' + panelNote, 'ok');
  });

  els.fetchModelsBtn.addEventListener('click', async () => {
    clearErrors();
    const rawBaseUrl = els.baseUrl.value.trim();
    if (!isValidBaseUrl(rawBaseUrl)) {
      els.baseUrlError.textContent = '地址无效：必须以 http:// 或 https:// 开头，且不能包含空格';
      els.baseUrl.setAttribute('aria-invalid', 'true');
      setStatus('请先填写正确的接口地址，再拉取模型列表。', 'error');
      return;
    }
    const original = els.fetchModelsBtn.textContent;
    els.fetchModelsBtn.disabled = true;
    els.fetchModelsBtn.textContent = '拉取中…';
    setStatus('正在请求 ' + buildModelsEndpoint(rawBaseUrl) + ' …', 'info');
    try {
      // 空 API Key 也照常请求：本地 Ollama / LM Studio 之类的服务不需要鉴权
      const result = await requestModelList({ baseUrl: rawBaseUrl, apiKey: els.apiKey.value });
      if (result && result.ok && Array.isArray(result.models)) {
        renderModelOptions(result.models);
        const current = els.model.value.trim();
        const hit = result.models.some((model) => model && model.id === current);
        setStatus(
          '✅ 已拉取 ' + result.models.length + ' 个模型' + (current && !hit ? '（默认模型「' + current + '」不在列表中，请确认它是否仍可用）' : '') + '，点「默认模型」输入框可选。',
          'ok'
        );
      } else {
        setStatus('❌ ' + ((result && (result.error || result.message)) || '拉取模型列表失败'), 'error');
      }
    } finally {
      els.fetchModelsBtn.disabled = false;
      els.fetchModelsBtn.textContent = original;
    }
  });

  els.testBtn.addEventListener('click', async () => {
    const config = collectForm();
    if (!config) {
      setStatus('请先修正上面的错误再测试。', 'error');
      return;
    }
    const original = els.testBtn.textContent;
    els.testBtn.disabled = true;
    els.testBtn.textContent = '测试中…';
    setStatus('正在请求 ' + buildChatEndpoint(config.baseUrl) + ' …', 'info');
    try {
      const result = await requestTestConnection(config);
      if (result && result.ok) {
        setStatus('✅ ' + (result.message || '连接成功'), 'ok');
      } else {
        setStatus('❌ ' + ((result && result.message) || '连接失败，请检查接口地址与密钥。'), 'error');
      }
    } finally {
      els.testBtn.disabled = false;
      els.testBtn.textContent = original;
    }
  });

  els.resetBtn.addEventListener('click', () => {
    fillForm(normalizeConfig(DEFAULT_CONFIG));
    setStatus('已填入默认值（尚未保存），点击「保存」后生效。', 'info');
  });
}

async function init() {
  const config = await readStoredConfig();
  fillForm(config);
  // 侧边栏之前拉取过模型列表的话，这里直接预填 datalist，省一次网络请求
  try {
    const cache = await readModelsCache();
    if (cache && Array.isArray(cache.models) && cache.models.length && cache.baseUrl === config.baseUrl) {
      renderModelOptions(cache.models);
      if (els.modelsHint) {
        els.modelsHint.textContent = '本地缓存了 ' + cache.models.length + ' 个模型（' + new Date(cache.at || Date.now()).toLocaleString() + ' 拉取），可点「拉取模型列表」刷新。';
      }
    }
  } catch {
    // 缓存读取失败不影响使用
  }
  bindEvents();
  setStatus('配置只保存在本机，修改后点「保存」生效。', 'info');
}

init().catch((error) => {
  setStatus('初始化失败：' + (error && error.message ? error.message : error), 'error');
});
