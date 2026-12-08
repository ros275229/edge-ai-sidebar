// 模型列表（GET {baseUrl}/models）相关纯逻辑：endpoint 构造 + 响应解析。
// 不依赖 chrome / document，可直接在 Node 下单元测试。
//
// 兼容三种常见返回结构：
//   { "data": [{ "id": "gpt-4o-mini", ... }] }   // OpenAI 官方
//   [ "llama3.1", "qwen2.5" ]                    // 直接数组（部分网关）
//   { "models": [{ "name": "llama3.1" }] }       // Ollama 风格

import { DEFAULT_CONFIG, LIMITS, normalizeBaseUrl } from './config.js';

/** 候选字段：不同厂商的模型条目字段名不一致 */
const ID_FIELDS = ['id', 'model', 'name'];
const LABEL_FIELDS = ['label', 'display_name', 'name'];

/** 由 baseUrl 得到 GET /models 的地址（不会拼成 /models/models） */
export function buildModelsEndpoint(baseUrl) {
  const base = normalizeBaseUrl(baseUrl) || DEFAULT_CONFIG.baseUrl;
  // 用户可能把 .../models 直接粘成 baseUrl，这里先剥掉再拼，避免重复
  const trimmed = base.replace(/\/models$/i, '').replace(/\/+$/, '');
  return trimmed + '/models';
}

function firstString(item, fields) {
  if (!item || typeof item !== 'object') return '';
  for (const field of fields) {
    const value = item[field];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/** 从一条模型记录中取出 id（兼容字符串条目） */
export function pickModelId(item) {
  if (typeof item === 'string') return item.trim();
  return firstString(item, ID_FIELDS);
}

/** 展示名：厂商给了更友好的名字就用，否则回退成 id */
export function pickModelLabel(item, id) {
  const label = firstString(item, LABEL_FIELDS);
  return label && label !== id ? label : id;
}

/**
 * 从 /models 的响应里解析模型列表。
 * @param {unknown} payload JSON.parse 之后的对象
 * @param {number} [limit] 最多保留多少条
 * @returns {Array<{id: string, label: string}>} 去重、去空、按 id 升序
 */
export function parseModels(payload, limit = LIMITS.MAX_MODELS) {
  let list = null;
  if (Array.isArray(payload)) {
    list = payload;
  } else if (payload && typeof payload === 'object') {
    if (Array.isArray(payload.data)) list = payload.data;
    else if (Array.isArray(payload.models)) list = payload.models;
  }
  if (!Array.isArray(list)) return [];

  const max = Math.max(1, Math.floor(Number(limit)) || LIMITS.MAX_MODELS);
  const seen = new Set();
  const models = [];
  for (const item of list) {
    const id = pickModelId(item);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label: pickModelLabel(item, id) });
  }
  models.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return models.slice(0, max);
}

/**
 * 合并服务端模型与用户自定义模型。
 * @param {Array<{id: string, label: string}>} serverModels
 * @param {string[]} customModels 用户手动添加的模型 ID
 * @returns {Array<{id: string, label: string, custom: boolean}>}
 */
export function mergeModels(serverModels, customModels) {
  const byId = new Map();
  for (const model of Array.isArray(serverModels) ? serverModels : []) {
    const id = model && typeof model.id === 'string' ? model.id.trim() : '';
    if (!id || byId.has(id)) continue;
    byId.set(id, { id, label: typeof model.label === 'string' && model.label.trim() ? model.label.trim() : id, custom: false });
  }
  for (const raw of Array.isArray(customModels) ? customModels : []) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (!id) continue;
    const existing = byId.get(id);
    if (existing) {
      byId.set(id, { ...existing, custom: true });
    } else {
      byId.set(id, { id, label: id, custom: true });
    }
  }
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** 按关键字过滤模型（大小写不敏感，匹配 id 或展示名） */
export function filterModels(models, keyword) {
  const word = typeof keyword === 'string' ? keyword.trim().toLowerCase() : '';
  if (!word) return Array.isArray(models) ? models.slice() : [];
  const list = Array.isArray(models) ? models : [];
  return list.filter((model) => {
    const id = model && typeof model.id === 'string' ? model.id.toLowerCase() : '';
    const label = model && typeof model.label === 'string' ? model.label.toLowerCase() : '';
    return id.includes(word) || label.includes(word);
  });
}
