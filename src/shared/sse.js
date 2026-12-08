// OpenAI 兼容接口的 SSE 流解析器（纯逻辑，不依赖任何浏览器 API，可直接在 Node 下测试）。
//
// 支持的输入形态：
//   data: {"choices":[{"delta":{"content":"你"}}]}
//   data: [DONE]
//   空行 / 注释行（": ping"）/ event: 等字段行 → 忽略
//   data: {"error":{...}} → 通过 onError 上报
// 容忍性：
//   - JSON 跨 chunk 被切断：只在遇到完整换行时才解析，天然安全
//   - 非法 JSON、非 data 行 → 计入 stats.malformed，不抛异常
//   - 未以 data: 开头但看起来是 JSON 的行（少数代理会这样发）→ 也尝试解析

const DONE_SENTINEL = '[DONE]';

/** 从一条 SSE data 负载里抽出增量文本 */
export function extractDelta(json) {
  if (!json || typeof json !== 'object') return '';
  const choices = Array.isArray(json.choices) ? json.choices : [];
  if (!choices.length) return '';
  const choice = choices[0] || {};
  const parts = [];

  const collect = (value) => {
    if (typeof value === 'string') {
      parts.push(value);
    } else if (Array.isArray(value)) {
      // 多模态风格的分段内容：[{type:'text', text:'...'}]
      for (const piece of value) {
        if (typeof piece === 'string') parts.push(piece);
        else if (piece && typeof piece.text === 'string') parts.push(piece.text);
      }
    }
  };

  if (choice.delta && typeof choice.delta === 'object') collect(choice.delta.content);
  if (!parts.length && choice.message && typeof choice.message === 'object') collect(choice.message.content);
  if (!parts.length && typeof choice.text === 'string') parts.push(choice.text);
  return parts.join('');
}

/**
 * 创建 SSE 解析器。
 * @param {object} [options]
 * @param {(text: string) => void} [options.onDelta] 每次拿到增量文本时回调
 * @param {() => void} [options.onDone] 收到 [DONE] 时回调
 * @param {(message: string) => void} [options.onError] 服务端以 data:{"error":...} 形式报错时回调
 */
export function createSseParser(options = {}) {
  const onDelta = typeof options.onDelta === 'function' ? options.onDelta : () => {};
  const onDone = typeof options.onDone === 'function' ? options.onDone : () => {};
  const onError = typeof options.onError === 'function' ? options.onError : () => {};

  let buffer = '';
  let done = false;
  const stats = { deltas: 0, malformed: 0, events: 0, errorEvents: 0 };

  function handlePayload(payload) {
    if (!payload) return;
    if (payload === DONE_SENTINEL) {
      done = true;
      onDone();
      return;
    }
    let json;
    try {
      json = JSON.parse(payload);
    } catch {
      stats.malformed += 1;
      return;
    }
    if (json && typeof json === 'object' && json.error) {
      stats.errorEvents += 1;
      const err = json.error;
      const message = typeof err === 'string' ? err : typeof err.message === 'string' ? err.message : '服务端返回错误';
      onError(message);
      return;
    }
    const text = extractDelta(json);
    if (text) {
      stats.deltas += 1;
      onDelta(text);
    }
  }

  function handleLine(rawLine) {
    if (done) return;
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (!line) return; // 空行 = 事件分隔
    if (line.startsWith(':')) return; // 注释 / 心跳
    stats.events += 1;

    let payload;
    if (line.startsWith('data:')) {
      let rest = line.slice(5);
      if (rest.startsWith(' ')) rest = rest.slice(1);
      payload = rest.trim();
    } else if (line.startsWith('{') || line.startsWith('[')) {
      // 少数网关直接吐 NDJSON，做一次兼容
      payload = line.trim();
    } else {
      return; // event: / id: / retry: 等字段忽略
    }
    handlePayload(payload);
  }

  return {
    /** 送入一段原始文本（可以是任意切分的 chunk） */
    push(chunk) {
      if (typeof chunk !== 'string' || !chunk) return;
      if (done) return;
      buffer += chunk;
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        handleLine(line);
        if (done) {
          buffer = '';
          return;
        }
        newlineIndex = buffer.indexOf('\n');
      }
    },
    /** 流结束时把残留的、没有换行结尾的最后一行也处理掉 */
    flush() {
      if (done) return;
      const rest = buffer;
      buffer = '';
      if (rest) handleLine(rest);
    },
    /** 是否已收到 [DONE] */
    get isDone() {
      return done;
    },
    /** 统计信息（用于诊断） */
    get stats() {
      return { ...stats };
    }
  };
}
