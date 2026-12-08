// 轻量 Markdown 渲染：全部用 textContent / createElement 构造节点，
// 绝不把模型输出塞进 innerHTML，避免 XSS。
//
// 支持：围栏代码块（带复制按钮）、行内代码、加粗、斜体、标题、有序/无序列表、
//       引用、分隔线、链接（仅 http/https）。不支持表格、图片、嵌套列表等复杂语法。

const FENCE_OPEN = /^\s*```(.*)$/;
const FENCE_CLOSE = /^\s*```\s*$/;
const HEADING = /^\s*(#{1,6})\s+(.*)$/;
const UNORDERED = /^\s*[-*+]\s+(.*)$/;
const ORDERED = /^\s*(\d+)[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const RULE = /^\s*(?:[-*_]\s*){3,}$/;

/** 行内解析用的正则模板（每次解析都新建实例，避免递归调用互相污染 lastIndex） */
const INLINE_SOURCE =
  '(`[^`\\n]+`)|(\\*\\*[^*\\n]+\\*\\*)|(__[^_\\n]+__)|(\\*[^*\\n]+\\*)|(\\[[^\\]\\n]*\\]\\((https?:\\/\\/[^\\s)]+)\\))|(<https?:\\/\\/[^>\\s]+>)';

/** 复制文本：优先 Clipboard API，失败时退回 execCommand（临时节点只放在我们自己的 Shadow DOM 里） */
async function copyText(text, container) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 继续尝试兜底方案
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'readonly');
    area.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0;';
    const mount = container || document.documentElement;
    mount.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return !!ok;
  } catch {
    return false;
  }
}

/** 生成带复制按钮的代码块 */
function buildCodeBlock(doc, code, lang, streaming, options) {
  const wrap = doc.createElement('div');
  wrap.className = 'k-code';

  const head = doc.createElement('div');
  head.className = 'k-code-head';

  const langLabel = doc.createElement('span');
  langLabel.className = 'k-code-lang';
  langLabel.textContent = lang || (streaming ? '代码（生成中）' : '代码');

  const copyButton = doc.createElement('button');
  copyButton.type = 'button';
  copyButton.className = 'k-copy';
  copyButton.textContent = '复制';
  copyButton.addEventListener('click', () => {
    copyText(code, options.copyRoot).then((ok) => {
      copyButton.textContent = ok ? '已复制' : '复制失败';
      setTimeout(() => {
        copyButton.textContent = '复制';
      }, 1500);
    });
  });

  const pre = doc.createElement('pre');
  pre.className = 'k-pre';
  const codeEl = doc.createElement('code');
  codeEl.textContent = code.length ? code : ' ';
  pre.appendChild(codeEl);

  head.appendChild(langLabel);
  head.appendChild(copyButton);
  wrap.appendChild(head);
  wrap.appendChild(pre);
  return wrap;
}

/** 行内元素解析：纯文本 + 代码/加粗/斜体/链接 */
function appendInline(parent, text, doc, options, depth = 0) {
  const source = typeof text === 'string' ? text : '';
  if (!source) return;
  if (depth > 2) {
    parent.appendChild(doc.createTextNode(source));
    return;
  }

  // 关键：每个递归层级用独立的 RegExp 实例。共用带 g 标志的正则时，
  // 递归调用会改写 lastIndex，导致外层循环反复匹配同一个 token（死循环）。
  const pattern = new RegExp(INLINE_SOURCE, 'g');
  let cursor = 0;
  let match = pattern.exec(source);
  while (match) {
    if (match.index > cursor) parent.appendChild(doc.createTextNode(source.slice(cursor, match.index)));
    const token = match[0];

    if (token.startsWith('`')) {
      const code = doc.createElement('code');
      code.className = 'k-inline-code';
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    } else if (token.startsWith('**') || token.startsWith('__')) {
      const strong = doc.createElement('span');
      strong.className = 'k-strong';
      appendInline(strong, token.slice(2, -2), doc, options, depth + 1);
      parent.appendChild(strong);
    } else if (token.startsWith('*')) {
      const em = doc.createElement('em');
      em.className = 'k-em';
      appendInline(em, token.slice(1, -1), doc, options, depth + 1);
      parent.appendChild(em);
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch) {
        const anchor = doc.createElement('a');
        anchor.className = 'k-link';
        anchor.href = linkMatch[2];
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = linkMatch[1] || linkMatch[2];
        parent.appendChild(anchor);
      } else {
        parent.appendChild(doc.createTextNode(token));
      }
    } else if (token.startsWith('<')) {
      const href = token.slice(1, -1);
      const anchor = doc.createElement('a');
      anchor.className = 'k-link';
      anchor.href = href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.textContent = href;
      parent.appendChild(anchor);
    } else {
      parent.appendChild(doc.createTextNode(token));
    }

    cursor = match.index + token.length;
    pattern.lastIndex = cursor;
    match = pattern.exec(source);
  }
  if (cursor < source.length) parent.appendChild(doc.createTextNode(source.slice(cursor)));
}

function isSpecialLine(line) {
  return (
    FENCE_OPEN.test(line) || HEADING.test(line) || UNORDERED.test(line) || ORDERED.test(line) || QUOTE.test(line) || RULE.test(line)
  );
}

/**
 * 把 Markdown 文本渲染成 DocumentFragment。
 * @param {string} text
 * @param {{doc?: Document, copyRoot?: Node}} [options]
 * @returns {DocumentFragment}
 */
export function renderMarkdown(text, options = {}) {
  const doc = options.doc || document;
  const settings = { copyRoot: options.copyRoot || null };
  const fragment = doc.createDocumentFragment();
  const source = typeof text === 'string' ? text : '';
  if (!source.trim()) return fragment;

  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let index = 0;
  let list = null;

  const flushList = () => {
    if (list) {
      fragment.appendChild(list.element);
      list = null;
    }
  };

  while (index < lines.length) {
    const line = lines[index];

    // 围栏代码块（流式输出时可能还没闭合，也要按代码块渲染）
    const fence = line.match(FENCE_OPEN);
    if (fence) {
      flushList();
      const info = fence[1].trim();
      const lang = info.split(/\s+/)[0] || '';
      const codeLines = [];
      let closed = false;
      index += 1;
      while (index < lines.length) {
        if (FENCE_CLOSE.test(lines[index])) {
          closed = true;
          index += 1;
          break;
        }
        codeLines.push(lines[index]);
        index += 1;
      }
      fragment.appendChild(buildCodeBlock(doc, codeLines.join('\n'), lang, !closed, settings));
      continue;
    }

    // 标题（层级整体下移两级，避免在侧边栏里过于张扬）
    const heading = line.match(HEADING);
    if (heading) {
      flushList();
      const level = Math.min(6, heading[1].length + 2);
      const element = doc.createElement('h' + level);
      element.className = 'k-h k-h' + heading[1].length;
      appendInline(element, heading[2], doc, settings);
      fragment.appendChild(element);
      index += 1;
      continue;
    }

    // 列表
    const unorderedMatch = line.match(UNORDERED);
    const orderedMatch = !unorderedMatch ? line.match(ORDERED) : null;
    if (unorderedMatch || orderedMatch) {
      const ordered = !!orderedMatch;
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { element: doc.createElement(ordered ? 'ol' : 'ul'), ordered };
        list.element.className = ordered ? 'k-ol' : 'k-ul';
      }
      const item = doc.createElement('li');
      appendInline(item, orderedMatch ? orderedMatch[2] : unorderedMatch[1], doc, settings);
      list.element.appendChild(item);
      index += 1;
      continue;
    }

    // 引用
    const quoteMatch = line.match(QUOTE);
    if (quoteMatch) {
      flushList();
      const blockquote = doc.createElement('blockquote');
      blockquote.className = 'k-quote';
      const buffer = [];
      while (index < lines.length) {
        const inner = lines[index].match(QUOTE);
        if (!inner) break;
        buffer.push(inner[1]);
        index += 1;
      }
      appendInline(blockquote, buffer.join('\n'), doc, settings);
      fragment.appendChild(blockquote);
      continue;
    }

    // 分隔线
    if (RULE.test(line)) {
      flushList();
      const hr = doc.createElement('hr');
      hr.className = 'k-hr';
      fragment.appendChild(hr);
      index += 1;
      continue;
    }

    // 空行
    if (!line.trim()) {
      flushList();
      index += 1;
      continue;
    }

    // 普通段落（连续的非特殊行合并为一个段落，保留软换行）
    flushList();
    const buffer = [];
    while (index < lines.length && lines[index].trim() && !isSpecialLine(lines[index])) {
      buffer.push(lines[index]);
      index += 1;
    }
    if (!buffer.length) {
      // 理论上不会发生；避免死循环
      index += 1;
      continue;
    }
    const paragraph = doc.createElement('p');
    paragraph.className = 'k-p';
    buffer.forEach((paragraphLine, lineIndex) => {
      if (lineIndex > 0) paragraph.appendChild(doc.createElement('br'));
      appendInline(paragraph, paragraphLine, doc, settings);
    });
    fragment.appendChild(paragraph);
  }

  flushList();
  return fragment;
}
