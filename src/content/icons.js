// 内联 SVG 图标库：全部为静态字符串（不含任何运行时数据），可安全 innerHTML。
// 统一 24 viewBox、stroke=currentColor，尺寸由 CSS 控制（默认 16px）。

function svg(body, filled = false) {
  const attrs = filled
    ? 'fill="currentColor" stroke="none"'
    : 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  return (
    '<svg class="k-ic" viewBox="0 0 24 24" ' +
    attrs +
    ' aria-hidden="true" focusable="false">' +
    body +
    '</svg>'
  );
}

export const ICONS = Object.freeze({
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  history: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  gear: svg(
    '<circle cx="12" cy="12" r="3.2"/>' +
      '<path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08A1.7 1.7 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08A1.7 1.7 0 0 0 20.91 10H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/>'
  ),
  theme: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17A8.5 8.5 0 0 0 12 3.5z" fill="currentColor" stroke="none"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  chevronDown: svg('<path d="M6 9.5l6 6 6-6"/>'),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2.34 6.34"/><path d="M20 5v6h-6"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  at: svg('<circle cx="12" cy="12" r="4"/><path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1"/>'),
  page: svg('<path d="M6 3.5h8L19 8.5v12H6z"/><path d="M14 3.5V9h5"/><path d="M9 13h6M9 16.5h6"/>'),
  paperclip: svg(
    '<path d="M20.4 11.05l-8.49 8.49a5.5 5.5 0 0 1-7.78-7.78l8.49-8.49a3.67 3.67 0 0 1 5.19 5.19l-8.5 8.48a1.83 1.83 0 0 1-2.59-2.59l7.78-7.78"/>'
  ),
  shield: svg('<path d="M12 3l7 3v5.5c0 4.4-3 8.1-7 9.5-4-1.4-7-5.1-7-9.5V6z"/>'),
  shieldCheck: svg(
    '<path d="M12 3l7 3v5.5c0 4.4-3 8.1-7 9.5-4-1.4-7-5.1-7-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>'
  ),
  arrowUp: svg('<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>'),
  stop: svg('<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>'),
  spark: svg(
    '<path d="M12 2.5c.6 4.9 4.6 8.9 9.5 9.5-4.9.6-8.9 4.6-9.5 9.5-.6-4.9-4.6-8.9-9.5-9.5 4.9-.6 8.9-4.6 9.5-9.5z" fill="currentColor" stroke="none"/>',
    false
  ),
  explain: svg('<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.33c-.7.28-1 .77-1 1.52v.25"/><circle cx="12" cy="16.6" r="0.4" fill="currentColor"/>'),
  translate: svg('<path d="M4 5.5h8M8 3.5v2M10.5 5.5c-.8 3.4-3.2 6.4-6 8"/><path d="M5.5 9c1.2 2.3 3.2 4.2 5.5 5.3"/><path d="M13 20l4-9.5L21 20M14.3 17h5.4"/>'),
  summarize: svg('<path d="M5 6h14M5 12h14M5 18h8"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  globe: svg('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.3 3.8 5.3 3.8 8.5s-1.3 6.2-3.8 8.5c-2.5-2.3-3.8-5.3-3.8-8.5s1.3-6.2 3.8-8.5z"/>'),
  file: svg('<path d="M6 3.5h8L19 8.5v12H6z"/><path d="M14 3.5V9h5"/>'),
  image: svg('<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4.5 17l4.5-4.5 3.5 3.5 3-3 4 4"/>'),
  chat: svg('<path d="M21 12a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 21l1.6-5.3A8.5 8.5 0 1 1 21 12z"/>')
});

/** 生成一个带图标的 span（图标是静态字符串，安全） */
export function iconNode(name, className = '') {
  const span = document.createElement('span');
  span.className = 'k-ic-wrap' + (className ? ' ' + className : '');
  span.innerHTML = ICONS[name] || '';
  return span;
}