// 网页正文抽取：给"页面"上下文和"总结本页"用的可读文本。
// 策略：优先语义容器（article / main / [role=main]），否则按段落文本密度挑一个块级根节点，
//       然后做一次轻量 DOM 遍历，跳过脚本/导航/页脚等噪声节点，最后压缩空白并截断。

import { LIMITS } from '../shared/config.js';

/** 直接跳过的标签 */
const SKIP_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'canvas',
  'iframe',
  'video',
  'audio',
  'nav',
  'footer',
  'aside',
  'header',
  'form',
  'button',
  'select',
  'option',
  'input',
  'textarea',
  'dialog',
  'menu'
]);

/** 这些标签结束后补一个换行，保证段落可读 */
const BLOCK_TAGS = new Set([
  'p',
  'div',
  'section',
  'article',
  'main',
  'li',
  'ul',
  'ol',
  'tr',
  'td',
  'th',
  'table',
  'blockquote',
  'pre',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'figure',
  'figcaption',
  'dd',
  'dt',
  'dl'
]);

const CANDIDATE_SELECTORS = [
  'article',
  'main',
  '[role="main"]',
  '[itemprop="articleBody"]',
  '#content',
  '.article-content',
  '.post-content',
  '.entry-content',
  '.markdown-body'
];

/** 粗略估算元素的可见文本长度（用 textContent，不触发重排） */
function roughLength(element) {
  if (!element) return 0;
  const text = element.textContent;
  return typeof text === 'string' ? text.length : 0;
}

/** 按段落文本密度挑选正文根节点 */
function pickByDensity(doc) {
  let best = null;
  let bestScore = 0;
  let scanned = 0;
  const blocks = doc.querySelectorAll('div,section,td,article,main');
  for (const block of blocks) {
    scanned += 1;
    if (scanned > 600) break; // 大页面做一次扫描上限，避免卡顿
    const paragraphs = block.querySelectorAll('p,li,h2,h3,pre,blockquote');
    if (!paragraphs.length) continue;
    let score = 0;
    for (const node of paragraphs) {
      const length = roughLength(node);
      if (length >= 30) score += length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = block;
    }
  }
  return bestScore >= 200 ? best : null;
}

/** 选择正文根节点 */
function pickRoot(doc) {
  for (const selector of CANDIDATE_SELECTORS) {
    let nodes;
    try {
      nodes = doc.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const node of nodes) {
      if (roughLength(node) >= 300) return node;
    }
  }
  return pickByDensity(doc) || doc.body;
}

/** 遍历根节点收集文本（迭代式，带节点数上限，避免深递归爆栈） */
function collectText(root, maxChars) {
  const parts = [];
  let total = 0;
  let truncated = false;
  const stack = [root];
  let visited = 0;

  while (stack.length) {
    if (visited > 30000) {
      truncated = true;
      break;
    }
    if (total >= maxChars) {
      truncated = true;
      break;
    }
    const node = stack.pop();
    visited += 1;
    if (!node) continue;

    if (node.nodeType === 3) {
      const raw = node.nodeValue;
      if (!raw) continue;
      const text = raw.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      parts.push(text);
      total += text.length + 1;
      continue;
    }
    if (node.nodeType !== 1) continue;

    const tag = typeof node.tagName === 'string' ? node.tagName.toLowerCase() : '';
    if (SKIP_TAGS.has(tag)) continue;
    if (node.getAttribute) {
      if (node.getAttribute('aria-hidden') === 'true') continue;
      if (node.hasAttribute('hidden')) continue;
      const role = node.getAttribute('role');
      if (role === 'navigation' || role === 'banner' || role === 'complementary') continue;
    }

    // 逆序压栈，保证按文档顺序出栈
    const children = node.childNodes;
    for (let index = children.length - 1; index >= 0; index -= 1) stack.push(children[index]);

    if (BLOCK_TAGS.has(tag)) {
      parts.push('\n');
      total += 1;
    }
  }

  const joined = parts
    .join('')
    .replace(/[\t\f\v\u00a0\u200b]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text: joined, truncated };
}

/**
 * 抽取当前页面可读正文。
 * @param {Document} [doc]
 * @param {{maxChars?: number}} [options]
 * @returns {{title: string, url: string, text: string, chars: number, truncated: boolean, source: string}}
 */
export function extractPageText(doc = document, options = {}) {
  const maxChars = Math.max(200, Math.floor(options.maxChars) || LIMITS.MAX_PAGE_CHARS);
  let title = '';
  let url = '';
  try {
    title = (doc && doc.title ? doc.title : '').replace(/\s+/g, ' ').trim();
    url = (doc && doc.location ? doc.location.href : '') || (typeof location !== 'undefined' ? location.href : '');
  } catch {
    // 忽略
  }

  try {
    if (!doc || !doc.body) {
      return { title: title || url, url, text: '', chars: 0, truncated: false, source: 'empty' };
    }
    const root = pickRoot(doc);
    if (!root) {
      return { title: title || url, url, text: '', chars: 0, truncated: false, source: 'empty' };
    }
    const { text, truncated } = collectText(root, maxChars);
    const chars = text.length;
    return {
      title: title || url || '（无标题）',
      url,
      text,
      chars,
      truncated: truncated || chars >= maxChars,
      source: root === doc.body ? 'body' : 'main'
    };
  } catch {
    return { title: title || url, url, text: '', chars: 0, truncated: false, source: 'error' };
  }
}
