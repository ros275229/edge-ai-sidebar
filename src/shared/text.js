// 文本处理纯函数（不依赖任何浏览器 API，可直接在 Node 下测试）。
// 说明：中文场景下"字符"用 Array.from 按码点切分，避免把 emoji / 生僻字切成半个。

/** 合并空白：把连续空格/Tab/不换行空格压缩，保留换行 */
export function collapseWhitespace(input) {
  return String(input === undefined || input === null ? '' : input)
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\f\v\u00a0\u200b]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 按码点截断，超出补省略号，返回纯字符串 */
export function truncateTitle(input, max = 24) {
  const text = collapseWhitespace(input).replace(/\n+/g, ' ');
  if (!text) return '新对话';
  const chars = Array.from(text);
  const limit = Math.max(1, Math.floor(max) || 1);
  if (chars.length <= limit) return text;
  const cut = chars.slice(0, limit).join('').replace(/[，,、.;；:：\s]+$/u, '');
  return cut + '…';
}

/** 按码点截断，返回 { text, truncated } */
export function truncateText(input, max) {
  const text = String(input === undefined || input === null ? '' : input);
  const limit = Math.max(0, Math.floor(max) || 0);
  const chars = Array.from(text);
  if (chars.length <= limit) return { text, truncated: false };
  return { text: chars.slice(0, limit).join(''), truncated: true };
}

/** 按码点计算字符数（中文、emoji 都按 1 计） */
export function countChars(input) {
  return Array.from(String(input === undefined || input === null ? '' : input)).length;
}

/** 生成简短的会话标题：从第一条用户消息派生 */
export function buildThreadTitle(firstUserMessage) {
  const text = collapseWhitespace(firstUserMessage).replace(/^【[^】]*】/, '').trim();
  return truncateTitle(text || '新对话', 24);
}

/** 毫秒时间戳 → "刚刚 / 3 分钟前 / 昨天 14:05 / 2026-03-02 14:05" */
export function formatRelativeTime(timestamp, now = Date.now()) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diff = Math.max(0, now - ts);
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return '刚刚';
  if (diff < hour) return Math.floor(diff / minute) + ' 分钟前';
  if (diff < day) return Math.floor(diff / hour) + ' 小时前';
  if (diff < 2 * day) return '昨天 ' + clock(ts);
  return dateString(ts) + ' ' + clock(ts);
}

function pad(num) {
  return String(num).padStart(2, '0');
}

function clock(timestamp) {
  const d = new Date(timestamp);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function dateString(timestamp) {
  const d = new Date(timestamp);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
