// 配置相关的纯逻辑：默认值、规范化、URL 校验。
// 注意：本模块不能触碰 chrome / document，方便直接放到 Node 里做单元测试。

/** chrome.storage.local 中保存模型配置的键 */
export const CONFIG_KEY = 'ai_sidebar_config';
/** 会话（线程）列表的存储键 */
export const THREADS_KEY = 'ai_sidebar_threads';
/** 界面状态（折叠状态、当前会话、主题）的存储键 */
export const UI_STATE_KEY = 'ai_sidebar_ui_state';
/** 模型列表缓存（GET {baseUrl}/models 的结果）的存储键 */
export const MODELS_CACHE_KEY = 'ai_sidebar_models_cache';

/** 默认系统提示词 */
export const DEFAULT_SYSTEM_PROMPT = [
  '你是「AI 侧边栏」，一个嵌入网页侧边栏的简体中文 AI 助手。',
  '请始终使用简体中文回答，语气专业、简洁、结构清晰。',
  '回答可以使用 Markdown：标题、有序/无序列表、行内代码与代码块。',
  '当用户提供网页内容（在【网页内容开始】与【网页内容结束】之间）时，优先基于该内容作答；',
  '不要编造网页中不存在的信息，若网页内容不足以回答，请明确说明。'
].join('');

/** 出厂默认配置（使用 DeepSeek 官方 OpenAI 兼容接口） */
export const DEFAULT_CONFIG = Object.freeze({
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  /** 默认模型（设置页里配置的那个） */
  model: 'deepseek-chat',
  /** 侧边栏面板里手动选择的模型；空字符串表示"跟随默认模型" */
  selectedModel: '',
  /** 用户手动输入并保存过的模型 ID（服务端列表里没有的也能用） */
  customModels: [],
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  temperature: 0.7
});

/** 各项硬上限（README 中有对应说明） */
export const LIMITS = Object.freeze({
  /** 最多保存多少个会话，超出按"最后更新时间"淘汰最旧的 */
  MAX_THREADS: 30,
  /** 单个会话最多保存多少条消息，超出从最早的消息开始淘汰 */
  MAX_MESSAGES_PER_THREAD: 200,
  /** 附加给模型的网页正文最多多少个字符 */
  MAX_PAGE_CHARS: 8000,
  /** 划词气泡触发所需的最少字符数（中文按字计） */
  MIN_SELECTION_CHARS: 8,
  /** 划词气泡最多接受的字符数 */
  MAX_SELECTION_CHARS: 3000,
  /** 发送给模型的历史消息条数上限（不含 system） */
  MAX_HISTORY_MESSAGES: 16,
  /** 会话标题截断长度 */
  MAX_TITLE_CHARS: 24,
  /** GET /models 最多保留多少个模型 */
  MAX_MODELS: 200,
  /** 最多保存多少个自定义模型 ID */
  MAX_CUSTOM_MODELS: 30,
  /** 单个模型 ID 的最大长度 */
  MAX_MODEL_ID_CHARS: 100,
  /** 单条消息最多附加多少个标签页 */
  MAX_TAB_ATTACHMENTS: 5,
  /** 单条消息最多附加多少个文件 / 图片 */
  MAX_FILE_ATTACHMENTS: 6,
  /** 单个文本文件最多读取多少字节 */
  MAX_FILE_BYTES: 512 * 1024,
  /** 单个文本文件附加给模型的字符上限 */
  MAX_FILE_CHARS: 6000,
  /** 单张图片源文件的最大字节数 */
  MAX_IMAGE_BYTES: 8 * 1024 * 1024,
  /** 图片超过该字节数时压缩到 IMAGE_DOWNSCALE_PX 以内 */
  IMAGE_KEEP_BYTES: 200 * 1024,
  /** 图片压缩后的最长边像素 */
  IMAGE_DOWNSCALE_PX: 1024
});

/** 判断是否为 http(s) 绝对地址 */
export function isValidBaseUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * 规范化接口地址：
 * - 去掉首尾空白与结尾斜杠
 * - 用户如果粘贴了完整的 .../chat/completions 或 .../models，自动剥掉后缀，
 *   避免后续拼出 /models/models 或 /chat/completions/chat/completions
 */
export function normalizeBaseUrl(value) {
  let url = typeof value === 'string' ? value.trim() : '';
  url = url.replace(/\s+/g, '');
  url = url.replace(/\/+$/, '');
  // 最多剥两层，兼容 ".../v1/models" 这类粘错的位置
  for (let round = 0; round < 2; round += 1) {
    const next = url.replace(/\/(?:chat\/completions|models)$/i, '');
    if (next === url) break;
    url = next.replace(/\/+$/, '');
  }
  return url;
}

/** 由 baseUrl 得到最终的 chat/completions 地址（OpenAI 兼容协议） */
export function buildChatEndpoint(baseUrl) {
  const base = normalizeBaseUrl(baseUrl) || DEFAULT_CONFIG.baseUrl;
  return base + '/chat/completions';
}

/** 温度收敛到 [0, 2]，非法值回退到默认 */
export function clampTemperature(value, fallback = DEFAULT_CONFIG.temperature) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(2, Math.max(0, Math.round(num * 100) / 100));
}

/** 把任意输入收敛成一份合法配置（缺字段用默认值补全） */
export function normalizeConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const rawBase = typeof source.baseUrl === 'string' && source.baseUrl.trim() ? source.baseUrl : DEFAULT_CONFIG.baseUrl;
  const baseUrl = normalizeBaseUrl(rawBase) || DEFAULT_CONFIG.baseUrl;
  const model = typeof source.model === 'string' && source.model.trim() ? source.model.trim() : DEFAULT_CONFIG.model;
  return {
    baseUrl,
    apiKey: typeof source.apiKey === 'string' ? source.apiKey.trim() : DEFAULT_CONFIG.apiKey,
    model,
    selectedModel: normalizeModelId(source.selectedModel),
    customModels: normalizeCustomModels(source.customModels),
    systemPrompt: typeof source.systemPrompt === 'string' ? source.systemPrompt : DEFAULT_CONFIG.systemPrompt,
    temperature: clampTemperature(source.temperature)
  };
}

/** 单个模型 ID 的清洗：去空白、限长、非法类型归空 */
export function normalizeModelId(value) {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  if (!id) return '';
  return id.length > LIMITS.MAX_MODEL_ID_CHARS ? id.slice(0, LIMITS.MAX_MODEL_ID_CHARS) : id;
}

/** 自定义模型列表的清洗：去重、去空、限长、限量，保持首次出现顺序 */
export function normalizeCustomModels(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const list = [];
  for (const item of value) {
    const id = normalizeModelId(item);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    list.push(id);
    if (list.length >= LIMITS.MAX_CUSTOM_MODELS) break;
  }
  return list;
}

/** 面板实际使用的模型：手动选择优先，否则用默认模型 */
export function resolveActiveModel(config) {
  if (!config || typeof config !== 'object') return DEFAULT_CONFIG.model;
  const selected = normalizeModelId(config.selectedModel);
  if (selected) return selected;
  return normalizeModelId(config.model) || DEFAULT_CONFIG.model;
}

/** 展示用的密钥掩码：sk-abcd****wxyz */
export function maskApiKey(key) {
  const value = typeof key === 'string' ? key.trim() : '';
  if (!value) return '（未填写）';
  if (value.length <= 8) return '****';
  return value.slice(0, 4) + '****' + value.slice(-4);
}

/** 权限模式：ask=需要审批（读取其它标签页前先征求同意），auto=完全授权 */
export const PERMISSION_MODES = Object.freeze({ ASK: 'ask', AUTO: 'auto' });

/** 规范化权限模式，非法值回退到「需要审批」 */
export function normalizePermissionMode(value) {
  return value === PERMISSION_MODES.AUTO ? PERMISSION_MODES.AUTO : PERMISSION_MODES.ASK;
}
