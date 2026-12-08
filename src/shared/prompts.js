// 提示词构造（纯逻辑，可在 Node 下测试）：
// - 划词动作 → 用户提示词
// - 网页正文 → 上下文块
// - 会话历史 → OpenAI messages 数组

import { LIMITS } from './config.js';
import { truncateText } from './text.js';

/** 划词气泡的四个动作 */
export const SELECTION_ACTIONS = Object.freeze({
  explain: {
    label: '解释',
    build: (text) =>
      [
        '请用简体中文解释下面这段内容：先用一句话给出总体结论，再分点说明关键概念与背景。',
        '如果出现专业术语，请补充通俗易懂的说明。',
        '',
        wrapSelection(text)
      ].join('\n')
  },
  translate: {
    label: '翻译',
    build: (text) =>
      [
        '请翻译下面这段内容：如果原文主要是中文，请翻译成地道的英文；如果原文主要是其他语言，请翻译成简体中文。',
        '只输出译文，专有名词可以保留原文。',
        '',
        wrapSelection(text)
      ].join('\n')
  },
  summarize: {
    label: '总结',
    build: (text) =>
      ['请用简体中文总结下面这段内容的要点，最多 5 条，每条一句话。', '', wrapSelection(text)].join('\n')
  },
  ask: {
    label: '问问 AI',
    build: (text) =>
      ['我想针对下面这段内容提问，请先简要概括它讲什么，再等待我补充问题。', '', wrapSelection(text)].join('\n')
  }
});

/** 网页任务（总结本页 / 本页要点）对应的提示词 */
export function buildPageTaskPrompt(kind) {
  if (kind === 'points') {
    return [
      '请阅读我提供的网页内容，提炼核心要点：',
      '1. 先用一句话概括网页主题；',
      '2. 再用有序列表列出 3-6 条关键要点，每条不超过 40 字；',
      '3. 最后用一行说明"适合谁看"。'
    ].join('\n');
  }
  return [
    '请阅读我提供的网页内容，并给出中文总结：',
    '1. 第一句说明这篇网页在讲什么；',
    '2. 再用 3-6 句话介绍主要内容（按逻辑顺序，不要逐段翻译）；',
    '3. 最后用无序列表列出 2-3 条最值得关注的信息。'
  ].join('\n');
}

/** 把选中文本包进清晰的分隔符，避免模型把正文当成指令 */
export function wrapSelection(text) {
  const body = String(text === undefined || text === null ? '' : text)
    .trim()
    .replace(/【选中内容开始】/g, '')
    .replace(/【选中内容结束】/g, '');
  return ['【选中内容开始】', body, '【选中内容结束】'].join('\n');
}

/** 划词动作 → 完整提示词 */
export function buildSelectionPrompt(action, text) {
  const target = SELECTION_ACTIONS[action] || SELECTION_ACTIONS.explain;
  return target.build(String(text === undefined || text === null ? '' : text));
}

/**
 * 网页正文 → 上下文块。超长时截断并显式告知模型。
 * @param {{title?: string, url?: string, text?: string}} page
 * @param {number} [maxChars]
 */
export function buildPageContextBlock(page, maxChars = LIMITS.MAX_PAGE_CHARS) {
  const text = page && typeof page.text === 'string' ? page.text.trim() : '';
  if (!text) return '';
  const capped = truncateText(text, maxChars);
  const header = ['【网页内容开始】', '标题：' + ((page && page.title) || '（无标题）'), '网址：' + ((page && page.url) || '')];
  const tail = capped.truncated ? ['（正文过长，以上为前 ' + capped.text.length + ' 字）'] : [];
  return [...header, '正文：', capped.text, ...tail, '【网页内容结束】'].join('\n');
}

/**
 * 附加标签页正文 → 上下文块（@ 选择器选中的其它标签页）。
 * @param {{title?: string, url?: string, text?: string}} tab
 * @param {number} [maxChars]
 */
export function buildTabContextBlock(tab, maxChars = LIMITS.MAX_PAGE_CHARS) {
  const text = tab && typeof tab.text === 'string' ? tab.text.trim() : '';
  if (!text) return '';
  const capped = truncateText(text, maxChars);
  const header = ['【标签页内容开始】', '标题：' + ((tab && tab.title) || '（无标题）'), '网址：' + ((tab && tab.url) || '')];
  const tail = capped.truncated ? ['（正文过长，以上为前 ' + capped.text.length + ' 字）'] : [];
  return [...header, '正文：', capped.text, ...tail, '【标签页内容结束】'].join('\n');
}

/**
 * 文本文件附件 → 上下文块。
 * @param {{name?: string, text?: string}} file
 * @param {number} [maxChars]
 */
export function buildFileContextBlock(file, maxChars = LIMITS.MAX_FILE_CHARS) {
  const text = file && typeof file.text === 'string' ? file.text.trim() : '';
  if (!text) return '';
  const capped = truncateText(text, maxChars);
  const header = ['【文件内容开始】', '文件名：' + ((file && file.name) || '（未命名）')];
  const tail = capped.truncated ? ['（文件过长，以上为前 ' + capped.text.length + ' 字）'] : [];
  return [...header, capped.text, ...tail, '【文件内容结束】'].join('\n');
}

/** 消息附件是否含有有效内容（用于判断"空文本但有附件"的消息是否可发送） */
export function hasAttachmentPayload(attachments) {
  if (!Array.isArray(attachments)) return false;
  return attachments.some((item) => {
    if (!item || typeof item !== 'object') return false;
    if (item.kind === 'image') return typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:image/');
    if (item.kind === 'file') return typeof item.text === 'string' && !!item.text.trim();
    if (item.kind === 'tab') return typeof item.url === 'string' && !!item.url;
    if (item.kind === 'quote') return typeof item.text === 'string' && !!item.text.trim();
    return false;
  });
}

/**
 * 组装 OpenAI messages。
 * - 文本文件附件随所在消息一起发送（【文件内容开始】块）；
 * - 图片附件只随最后一条用户消息发送（OpenAI vision 多段 content），避免每轮重复上传；
 * - 标签页正文由调用方在请求时通过 pageBlock 传入（可合并多个块）；历史里的标签页只保留标题/网址引用。
 * @param {Array<{role: string, content: string, attachments?: Array}>} history 持久化的会话消息
 * @param {object} [options]
 * @param {string} [options.systemPrompt]
 * @param {string} [options.pageBlock] 附加到最后一条用户消息后的上下文（网页 / 标签页正文）
 * @param {number} [options.limit] 历史消息条数上限
 */
export function composeMessages(history, options = {}) {
  const systemPrompt = typeof options.systemPrompt === 'string' ? options.systemPrompt.trim() : '';
  const pageBlock = typeof options.pageBlock === 'string' ? options.pageBlock.trim() : '';
  const limit = Math.max(1, Math.floor(options.limit) || LIMITS.MAX_HISTORY_MESSAGES);

  const usable = (Array.isArray(history) ? history : []).filter((message) => {
    if (!message || typeof message !== 'object') return false;
    if (message.role !== 'user' && message.role !== 'assistant') return false;
    if (typeof message.content !== 'string') return false;
    if (message.content.trim().length > 0) return true;
    return message.role === 'user' && hasAttachmentPayload(message.attachments);
  });

  const picked = usable.slice(-limit);

  // 最后一条用户消息的下标：图片与 pageBlock 都只挂在它上面
  let lastUserIndex = -1;
  for (let index = picked.length - 1; index >= 0; index -= 1) {
    if (picked[index].role === 'user') {
      lastUserIndex = index;
      break;
    }
  }

  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });

  picked.forEach((message, index) => {
    if (message.role !== 'user') {
      messages.push({ role: 'assistant', content: message.content });
      return;
    }

    const attachments = Array.isArray(message.attachments) ? message.attachments : [];
    const parts = [message.content.trim()];

    for (const item of attachments) {
      if (item && item.kind === 'quote' && typeof item.text === 'string' && item.text.trim()) {
        parts.push(wrapSelection(item.text));
      }
    }

    for (const item of attachments) {
      if (item && item.kind === 'file') {
        const block = buildFileContextBlock(item);
        if (block) parts.push(block);
      }
    }

    // 历史消息里的标签页只保留引用（正文在发送当时已通过 pageBlock 提供）
    if (index !== lastUserIndex) {
      for (const item of attachments) {
        if (item && item.kind === 'tab' && item.url) {
          parts.push('【引用标签页】' + (item.title || '（无标题）') + '（' + item.url + '）');
        }
      }
    }

    const text = parts.filter(Boolean).join('\n\n');
    const images =
      index === lastUserIndex
        ? attachments.filter((item) => item && item.kind === 'image' && typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:image/'))
        : [];

    if (images.length) {
      const content = [{ type: 'text', text: text || '请结合我提供的图片内容回答。' }];
      for (const image of images) {
        content.push({ type: 'image_url', image_url: { url: image.dataUrl } });
      }
      messages.push({ role: 'user', content });
    } else {
      messages.push({ role: 'user', content: text || '请结合我提供的附件内容回答。' });
    }
  });

  if (pageBlock && lastUserIndex >= 0) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role !== 'user') continue;
      const target = messages[index];
      if (Array.isArray(target.content)) {
        const textPart = target.content.find((part) => part.type === 'text');
        if (textPart) textPart.text += '\n\n' + pageBlock;
      } else {
        target.content += '\n\n' + pageBlock;
      }
      break;
    }
  }
  return messages;
}
