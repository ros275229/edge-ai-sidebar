// 侧边栏样式：全部注入 Shadow DOM 内部，绝不污染宿主页面。
// 视觉参考 Kimi 浏览器插件：中性黑白灰 + 少量品牌蓝 / 审批橙，
// 一体化圆角输入卡片、线性图标、圆形发送按钮，弱化"工具感"。
// 主题通过 CSS 变量控制：默认跟随系统，data-theme="light"/"dark" 可强制覆盖。

const DARK_VARS = `
  color-scheme: dark;
  --k-bg: #17181c;
  --k-bg-soft: #212228;
  --k-bg-elev: #1f2026;
  --k-text: #ececf1;
  --k-text-dim: #a6a7ae;
  --k-text-faint: #7f818a;
  --k-border: rgba(255, 255, 255, 0.09);
  --k-border-strong: rgba(255, 255, 255, 0.16);
  --k-accent: #6d8dff;
  --k-accent-strong: #8aa2ff;
  --k-accent-soft: rgba(109, 141, 255, 0.16);
  --k-warn: #f0a13c;
  --k-warn-soft: rgba(240, 161, 60, 0.14);
  --k-user-bubble: #2a2b33;
  --k-user-text: #ececf1;
  --k-send-bg: #ececf1;
  --k-send-text: #17181c;
  --k-danger: #ff6b6b;
  --k-danger-soft: rgba(255, 107, 107, 0.14);
  --k-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), 0 2px 10px rgba(0, 0, 0, 0.35);
  --k-shadow-soft: 0 6px 24px rgba(0, 0, 0, 0.4);
  --k-code-bg: #14161c;
`;

export const SIDEBAR_CSS = `
:host {
  all: initial;
}

.k-root {
  color-scheme: light;
  --k-font: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB",
    "Microsoft YaHei", "Source Han Sans SC", sans-serif;
  --k-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  --k-bg: #ffffff;
  --k-bg-soft: #f5f5f6;
  --k-bg-elev: #ffffff;
  --k-text: #1a1a1e;
  --k-text-dim: #63636b;
  --k-text-faint: #9a9aa2;
  --k-border: rgba(20, 20, 30, 0.08);
  --k-border-strong: rgba(20, 20, 30, 0.15);
  --k-accent: #3d6dff;
  --k-accent-strong: #2f5ceb;
  --k-accent-soft: rgba(61, 109, 255, 0.10);
  --k-warn: #e8890c;
  --k-warn-soft: rgba(232, 137, 12, 0.10);
  --k-user-bubble: #f2f3f5;
  --k-user-text: #1a1a1e;
  --k-send-bg: #1a1a1e;
  --k-send-text: #ffffff;
  --k-danger: #e5484d;
  --k-danger-soft: rgba(229, 72, 77, 0.10);
  --k-shadow: 0 16px 40px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(15, 23, 42, 0.08);
  --k-shadow-soft: 0 6px 24px rgba(15, 23, 42, 0.12);
  --k-code-bg: #f3f4f8;

  position: fixed;
  inset: 0;
  z-index: 2147483647;
  pointer-events: none;
  font-family: var(--k-font);
  font-size: 13px;
  line-height: 1.6;
  color: var(--k-text);
  text-align: left;
  direction: ltr;
  -webkit-font-smoothing: antialiased;
  box-sizing: border-box;
}

.k-root *,
.k-root *::before,
.k-root *::after {
  box-sizing: border-box;
}

@media (prefers-color-scheme: dark) {
  .k-root:not([data-theme="light"]) {${DARK_VARS}
  }
}

.k-root[data-theme="dark"] {${DARK_VARS}
}

/* ---------------- 图标 ---------------- */

.k-ic {
  display: block;
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
}

.k-ic-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
}

/* ---------------- 折叠时的启动按钮 ---------------- */

.k-launcher {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  margin: 0;
  padding: 0;
  border: 1px solid var(--k-border);
  border-radius: 50%;
  background: var(--k-bg-elev);
  color: var(--k-accent);
  cursor: pointer;
  pointer-events: auto;
  box-shadow: var(--k-shadow-soft);
  transition: opacity 0.22s ease, transform 0.28s cubic-bezier(0.22, 0.61, 0.36, 1), box-shadow 0.2s ease;
  opacity: 1;
}

.k-launcher .k-ic {
  width: 19px;
  height: 19px;
}

.k-launcher:hover {
  box-shadow: var(--k-shadow);
  transform: translateY(-50%) scale(1.06);
}

.k-launcher:focus-visible {
  outline: 2px solid var(--k-accent);
  outline-offset: 3px;
}

.k-root[data-open="true"] .k-launcher {
  opacity: 0;
  visibility: hidden;
  transform: translateY(-50%) translateX(18px);
  pointer-events: none;
}

/* ---------------- 面板 ---------------- */

.k-panel {
  position: absolute;
  top: 12px;
  bottom: 12px;
  right: 12px;
  width: min(380px, calc(100vw - 24px));
  display: flex;
  flex-direction: column;
  background: var(--k-bg);
  border: 1px solid var(--k-border);
  border-radius: 18px;
  box-shadow: var(--k-shadow);
  overflow: hidden;
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transform: translateX(calc(100% + 24px));
  transition: transform 0.28s cubic-bezier(0.22, 0.61, 0.36, 1), opacity 0.2s ease,
    visibility 0s linear 0.28s;
}

.k-root[data-open="true"] .k-panel {
  opacity: 1;
  visibility: visible;
  transform: none;
  pointer-events: auto;
  transition: transform 0.28s cubic-bezier(0.22, 0.61, 0.36, 1), opacity 0.2s ease, visibility 0s;
}

/* ---------------- 头部 ---------------- */

.k-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 10px 10px 14px;
  background: var(--k-bg);
}

.k-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.k-logo {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 8px;
  background: var(--k-accent-soft);
  color: var(--k-accent);
  flex: 0 0 auto;
}

.k-logo .k-ic {
  width: 13px;
  height: 13px;
}

.k-title {
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.k-header-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 0 0 auto;
}

.k-icon-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--k-text-dim);
  font-family: var(--k-font);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.16s ease, color 0.16s ease;
}

.k-icon-btn .k-ic {
  width: 15px;
  height: 15px;
}

.k-icon-btn:hover {
  background: var(--k-bg-soft);
  color: var(--k-text);
}

.k-icon-btn:focus-visible {
  outline: 2px solid var(--k-accent);
  outline-offset: 1px;
}

/* ---------------- 消息区 ---------------- */

.k-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 6px 14px 8px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}

.k-list::-webkit-scrollbar {
  width: 8px;
}

.k-list::-webkit-scrollbar-thumb {
  background: var(--k-border-strong);
  border-radius: 999px;
}

.k-list::-webkit-scrollbar-track {
  background: transparent;
}

.k-msg {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-width: 100%;
}

.k-msg-user {
  align-items: flex-end;
}

.k-msg-assistant {
  align-items: flex-start;
}

.k-bubble {
  max-width: 88%;
  padding: 9px 13px;
  border-radius: 14px;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.k-msg-user .k-bubble {
  background: var(--k-user-bubble);
  color: var(--k-user-text);
  white-space: pre-wrap;
}

/* 助手回复：无气泡底色，直接排在纸面上（Kimi 同款） */
.k-msg-assistant .k-bubble {
  background: transparent;
  color: var(--k-text);
  padding: 0 2px;
  max-width: 100%;
  width: 100%;
}

.k-msg-note {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 4px;
  font-size: 10.5px;
  color: var(--k-text-faint);
}

/* 用户消息里的附件 */
.k-msg-attach {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  max-width: 88%;
}

.k-msg-quote {
  max-width: 100%;
  padding: 7px 11px;
  border-left: 3px solid var(--k-accent);
  border-radius: 4px 10px 10px 4px;
  background: var(--k-bg-soft);
  color: var(--k-text-dim);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.k-msg-image {
  max-width: 148px;
  max-height: 110px;
  border-radius: 10px;
  border: 1px solid var(--k-border);
  object-fit: cover;
  display: block;
}

/* 首字节到达前的等待态 */
.k-thinking {
  color: var(--k-text-faint);
}

.k-thinking::before {
  content: "";
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 7px;
  border-radius: 50%;
  background: var(--k-accent);
  animation: k-pulse 1.1s ease-in-out infinite;
  vertical-align: 1px;
}

@keyframes k-pulse {
  0%, 100% { opacity: 0.35; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1); }
}

.k-cursor::after {
  content: "";
  display: inline-block;
  width: 7px;
  height: 14px;
  margin-left: 3px;
  border-radius: 2px;
  background: var(--k-accent);
  vertical-align: -2px;
  animation: k-blink 1s steps(2, start) infinite;
}

@keyframes k-blink {
  0%, 49% { opacity: 1; }
  50%, 100% { opacity: 0; }
}

/* ---------------- Markdown 排版 ---------------- */

.k-md > *:first-child { margin-top: 0; }
.k-md > *:last-child { margin-bottom: 0; }

.k-p {
  margin: 0 0 8px;
  white-space: pre-wrap;
}

.k-h {
  margin: 10px 0 6px;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.45;
}

.k-h1, .k-h2, .k-h3 { font-size: 14px; }

.k-ul, .k-ol {
  margin: 0 0 8px;
  padding-left: 20px;
}

.k-ul li, .k-ol li { margin: 2px 0; }

.k-quote {
  margin: 0 0 8px;
  padding: 2px 10px;
  border-left: 3px solid var(--k-accent);
  color: var(--k-text-dim);
  background: var(--k-accent-soft);
  border-radius: 0 8px 8px 0;
  white-space: pre-wrap;
}

.k-hr {
  margin: 10px 0;
  border: none;
  border-top: 1px solid var(--k-border);
}

.k-inline-code {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--k-code-bg);
  font-family: var(--k-mono);
  font-size: 11.5px;
  color: var(--k-text);
  word-break: break-word;
}

.k-strong { font-weight: 600; }
.k-em { font-style: italic; }

.k-link {
  color: var(--k-accent);
  text-decoration: none;
  border-bottom: 1px solid transparent;
}

.k-link:hover { border-bottom-color: var(--k-accent); }

.k-code {
  margin: 0 0 8px;
  border: 1px solid var(--k-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--k-code-bg);
}

.k-code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--k-border);
  background: var(--k-bg-soft);
}

.k-code-lang {
  font-family: var(--k-mono);
  font-size: 10.5px;
  color: var(--k-text-dim);
  text-transform: lowercase;
}

.k-copy {
  margin: 0;
  padding: 2px 8px;
  border: 1px solid var(--k-border-strong);
  border-radius: 6px;
  background: var(--k-bg);
  color: var(--k-text-dim);
  font-family: var(--k-font);
  font-size: 10.5px;
  cursor: pointer;
}

.k-copy:hover {
  color: var(--k-accent);
  border-color: var(--k-accent);
}

.k-pre {
  margin: 0;
  padding: 9px 10px;
  overflow-x: auto;
  font-family: var(--k-mono);
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--k-text);
  white-space: pre;
}

/* ---------------- 错误提示 ---------------- */

.k-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 12px 8px;
  padding: 8px 10px;
  border: 1px solid var(--k-danger);
  border-radius: 10px;
  background: var(--k-danger-soft);
  color: var(--k-danger);
  font-size: 12px;
}

.k-notice[hidden] { display: none; }

.k-notice-text {
  flex: 1 1 auto;
  min-width: 0;
  word-break: break-word;
  white-space: pre-wrap;
}

.k-notice-btn {
  flex: 0 0 auto;
  margin: 0;
  padding: 2px 8px;
  border: 1px solid var(--k-danger);
  border-radius: 6px;
  background: transparent;
  color: var(--k-danger);
  font-family: var(--k-font);
  font-size: 11.5px;
  cursor: pointer;
}

.k-notice-btn[hidden] { display: none; }

.k-notice-btn-alt {
  border-color: var(--k-accent);
  color: var(--k-accent);
}

.k-notice-btn-alt:focus-visible {
  outline: 2px solid var(--k-accent);
  outline-offset: 1px;
}

/* ---------------- 审批卡片 ---------------- */

.k-approval {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin: 0 12px 8px;
  padding: 10px 12px;
  border: 1px solid var(--k-warn);
  border-radius: 12px;
  background: var(--k-warn-soft);
}

.k-approval[hidden] { display: none; }

.k-approval-icon {
  display: inline-flex;
  color: var(--k-warn);
  margin-top: 1px;
}

.k-approval-body {
  flex: 1 1 auto;
  min-width: 0;
}

.k-approval-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--k-text);
}

.k-approval-text {
  font-size: 11.5px;
  color: var(--k-text-dim);
  line-height: 1.5;
  margin-top: 2px;
}

.k-approval-actions {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 0 0 auto;
}

.k-approval-btn {
  margin: 0;
  padding: 4px 10px;
  border: 1px solid var(--k-border-strong);
  border-radius: 8px;
  background: var(--k-bg);
  color: var(--k-text-dim);
  font-family: var(--k-font);
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}

.k-approval-btn:hover { color: var(--k-text); }

.k-approval-allow {
  border-color: transparent;
  background: var(--k-send-bg);
  color: var(--k-send-text);
  font-weight: 600;
}

.k-approval-allow:hover {
  color: var(--k-send-text);
  opacity: 0.88;
}

/* ---------------- 空态 ---------------- */

.k-empty {
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 56px 12px 20px;
  color: var(--k-text-dim);
  font-size: 12.5px;
  text-align: center;
}

.k-empty[data-visible="true"] { display: flex; }

.k-empty-logo {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: var(--k-accent-soft);
  color: var(--k-accent);
  margin-bottom: 4px;
}

.k-empty-logo .k-ic {
  width: 22px;
  height: 22px;
}

.k-empty-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--k-text);
}

.k-empty-sub {
  max-width: 260px;
  line-height: 1.6;
}

.k-empty-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  flex-wrap: wrap;
  justify-content: center;
}

.k-suggest {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 6px 13px;
  border: 1px solid var(--k-border-strong);
  border-radius: 999px;
  background: var(--k-bg);
  color: var(--k-text-dim);
  font-family: var(--k-font);
  font-size: 12px;
  cursor: pointer;
  transition: color 0.16s ease, border-color 0.16s ease, background 0.16s ease;
}

.k-suggest .k-ic {
  width: 14px;
  height: 14px;
}

.k-suggest:hover {
  color: var(--k-accent);
  border-color: var(--k-accent);
  background: var(--k-accent-soft);
}

.k-empty-hint {
  margin-top: 14px;
  font-size: 11px;
  color: var(--k-text-faint);
}

/* ---------------- 输入区（一体化卡片） ---------------- */

.k-composer-wrap {
  position: relative;
  flex: 0 0 auto;
  background: var(--k-bg);
  padding: 0 12px 12px;
}

.k-composer {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 9px 10px 8px;
  border: 1px solid var(--k-border-strong);
  border-radius: 16px;
  background: var(--k-bg-elev);
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}

.k-composer:focus-within {
  border-color: var(--k-accent);
  box-shadow: 0 0 0 3px var(--k-accent-soft);
}

.k-composer[data-drag="true"] {
  border-color: var(--k-accent);
  border-style: dashed;
  background: var(--k-accent-soft);
}

.k-input {
  display: block;
  width: 100%;
  min-height: 36px;
  max-height: 140px;
  margin: 0;
  padding: 2px 4px;
  border: none;
  background: transparent;
  color: var(--k-text);
  font-family: var(--k-font);
  font-size: 13px;
  line-height: 1.55;
  resize: none;
  outline: none;
  overflow-y: auto;
}

.k-input::placeholder { color: var(--k-text-faint); }

/* 附件 chips 行 */
.k-attach-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 1px 2px 4px;
}

.k-attach-row[hidden] { display: none; }

.k-attach-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 3px 6px;
  border: 1px solid var(--k-border);
  border-radius: 9px;
  background: var(--k-bg-soft);
  color: var(--k-text-dim);
  font-size: 11px;
  line-height: 1.4;
}

.k-attach-chip .k-ic {
  width: 13px;
  height: 13px;
}

.k-attach-page {
  color: var(--k-accent);
  background: var(--k-accent-soft);
  border-color: transparent;
}

.k-attach-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.k-attach-thumb {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  object-fit: cover;
  display: block;
}

.k-attach-favicon {
  width: 14px;
  height: 14px;
  border-radius: 3px;
  object-fit: contain;
  display: block;
  flex: 0 0 auto;
}

.k-attach-remove {
  display: grid;
  place-items: center;
  width: 15px;
  height: 15px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--k-text-faint);
  cursor: pointer;
  flex: 0 0 auto;
}

.k-attach-remove .k-ic {
  width: 9px;
  height: 9px;
}

.k-attach-remove:hover {
  background: var(--k-border);
  color: var(--k-text);
}

/* 工具条 */
.k-composer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.k-tool-group {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.k-tool-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--k-text-dim);
  cursor: pointer;
  transition: background 0.16s ease, color 0.16s ease;
}

.k-tool-btn .k-ic {
  width: 16px;
  height: 16px;
}

.k-tool-btn:hover {
  background: var(--k-bg-soft);
  color: var(--k-text);
}

.k-tool-btn:focus-visible {
  outline: 2px solid var(--k-accent);
  outline-offset: 1px;
}

.k-tool-btn[aria-pressed="true"] {
  color: var(--k-accent);
  background: var(--k-accent-soft);
}

.k-tool-btn.k-open {
  color: var(--k-accent);
  background: var(--k-accent-soft);
}

/* 权限按钮：审批模式橙色 / 完全授权常规色 */
.k-perm-btn[data-mode="ask"] { color: var(--k-warn); }
.k-perm-btn[data-mode="ask"]:hover { background: var(--k-warn-soft); color: var(--k-warn); }
.k-perm-btn[data-mode="ask"].k-open { background: var(--k-warn-soft); color: var(--k-warn); }

.k-bar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

/* 圆形发送 / 停止按钮 */
.k-send,
.k-stop {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 50%;
  cursor: pointer;
  flex: 0 0 auto;
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.k-send {
  background: var(--k-send-bg);
  color: var(--k-send-text);
}

.k-send .k-ic {
  width: 15px;
  height: 15px;
}

.k-send:hover:not(:disabled) { opacity: 0.85; }
.k-send:active:not(:disabled) { transform: scale(0.94); }

.k-send:disabled {
  opacity: 0.28;
  cursor: default;
}

.k-stop {
  background: var(--k-danger-soft);
  color: var(--k-danger);
  border: 1px solid var(--k-danger);
}

.k-stop .k-ic {
  width: 14px;
  height: 14px;
}

.k-send[hidden],
.k-stop[hidden] { display: none; }

/* ---------------- 模型选择 ---------------- */

.k-model-btn {
  flex: 0 1 auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  max-width: 132px;
  margin: 0;
  padding: 4px 6px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--k-text-dim);
  font-family: var(--k-font);
  font-size: 11.5px;
  line-height: 1.4;
  cursor: pointer;
  transition: background 0.16s ease, color 0.16s ease;
}

.k-model-btn:hover {
  background: var(--k-bg-soft);
  color: var(--k-text);
}

.k-model-btn.k-open {
  color: var(--k-accent);
  background: var(--k-accent-soft);
}

.k-model-btn:focus-visible {
  outline: 2px solid var(--k-accent);
  outline-offset: 1px;
}

.k-model-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.k-model-caret {
  display: inline-flex;
  flex: 0 0 auto;
  opacity: 0.7;
  transition: transform 0.16s ease;
}

.k-model-caret .k-ic {
  width: 11px;
  height: 11px;
}

.k-model-btn.k-open .k-model-caret { transform: rotate(180deg); }

.k-model-pop,
.k-tab-pop {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: calc(100% + 6px);
  z-index: 6;
  display: flex;
  flex-direction: column;
  max-height: 340px;
  background: var(--k-bg-elev);
  border: 1px solid var(--k-border);
  border-radius: 14px;
  box-shadow: var(--k-shadow-soft);
  overflow: hidden;
}

.k-model-pop[hidden],
.k-tab-pop[hidden] { display: none; }

.k-model-pop-head,
.k-tab-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px 6px 12px;
  border-bottom: 1px solid var(--k-border);
}

.k-model-pop-title,
.k-tab-pop-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--k-text);
}

.k-model-search,
.k-model-manual-input,
.k-tab-search {
  margin: 8px 10px 0;
  padding: 6px 9px;
  border: 1px solid var(--k-border-strong);
  border-radius: 8px;
  background: var(--k-bg-soft);
  color: var(--k-text);
  font-family: var(--k-font);
  font-size: 12px;
  line-height: 1.5;
  outline: none;
}

.k-model-search:focus,
.k-model-manual-input:focus,
.k-tab-search:focus {
  border-color: var(--k-accent);
  background: var(--k-bg);
}

.k-model-list,
.k-tab-list {
  margin-top: 6px;
  padding: 0 6px;
  overflow-y: auto;
  min-height: 0;
  max-height: 190px;
  display: flex;
  flex-direction: column;
  gap: 1px;
  scrollbar-width: thin;
}

.k-model-item,
.k-tab-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 6px 8px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--k-text);
  font-family: var(--k-font);
  font-size: 12.5px;
  line-height: 1.45;
  text-align: left;
  cursor: pointer;
}

.k-model-item:hover,
.k-model-item:focus-visible,
.k-tab-item:hover,
.k-tab-item:focus-visible {
  background: var(--k-bg-soft);
  outline: none;
}

.k-model-item[aria-selected="true"],
.k-tab-item[aria-selected="true"] {
  background: var(--k-accent-soft);
  color: var(--k-accent);
}

.k-model-item-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.k-model-item-tags {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}

.k-model-tag {
  padding: 0 5px;
  border-radius: 999px;
  background: var(--k-bg-soft);
  border: 1px solid var(--k-border);
  color: var(--k-text-faint);
  font-size: 9.5px;
}

.k-model-check,
.k-tab-check { color: var(--k-accent); }

.k-model-check .k-ic,
.k-tab-check .k-ic {
  width: 13px;
  height: 13px;
}

.k-model-fallback {
  color: var(--k-text-dim);
  border-bottom: 1px dashed var(--k-border);
  border-radius: 0;
}

.k-model-state,
.k-tab-state {
  padding: 8px 12px;
  font-size: 11.5px;
  color: var(--k-text-faint);
  word-break: break-word;
}

.k-model-state[hidden],
.k-tab-state[hidden] { display: none; }

.k-model-error {
  margin-bottom: 6px;
  color: var(--k-danger);
}

.k-model-retry {
  margin: 0;
  padding: 2px 10px;
  border: 1px solid var(--k-danger);
  border-radius: 6px;
  background: transparent;
  color: var(--k-danger);
  font-family: var(--k-font);
  font-size: 11px;
  cursor: pointer;
}

.k-model-manual {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 8px 10px 10px;
  border-top: 1px solid var(--k-border);
  margin-top: 6px;
}

.k-model-manual-input {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
}

.k-model-add {
  flex: 0 0 auto;
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--k-border-strong);
  border-radius: 8px;
  background: var(--k-bg);
  color: var(--k-text-dim);
  font-family: var(--k-font);
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}

.k-model-add:hover {
  color: var(--k-accent);
  border-color: var(--k-accent);
}

/* ---------------- 标签页选择器 ---------------- */

.k-tab-item-text {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.k-tab-item-title {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}

.k-tab-item-host {
  flex: 0 0 auto;
  margin-left: auto;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10.5px;
  color: var(--k-text-faint);
}

.k-tab-tag {
  flex: 0 0 auto;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--k-accent-soft);
  color: var(--k-accent);
  font-size: 9.5px;
  line-height: 1.7;
}

.k-tab-pop-foot {
  padding: 6px 12px 8px;
  border-top: 1px solid var(--k-border);
  margin-top: 6px;
  font-size: 10.5px;
  color: var(--k-text-faint);
}

/* ---------------- 权限菜单 ---------------- */

.k-perm-pop {
  position: absolute;
  left: 12px;
  bottom: calc(100% + 6px);
  z-index: 7;
  width: 264px;
  max-width: calc(100% - 24px);
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
  background: var(--k-bg-elev);
  border: 1px solid var(--k-border);
  border-radius: 14px;
  box-shadow: var(--k-shadow-soft);
}

.k-perm-pop[hidden] { display: none; }

.k-perm-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  width: 100%;
  margin: 0;
  padding: 8px 9px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--k-text);
  font-family: var(--k-font);
  text-align: left;
  cursor: pointer;
}

.k-perm-item:hover { background: var(--k-bg-soft); }

.k-perm-icon {
  display: inline-flex;
  margin-top: 1px;
  flex: 0 0 auto;
}

.k-perm-icon-ask { color: var(--k-warn); }
.k-perm-icon-auto { color: var(--k-accent); }

.k-perm-text {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.k-perm-name {
  font-size: 12.5px;
  font-weight: 600;
}

.k-perm-desc {
  font-size: 11px;
  color: var(--k-text-faint);
  line-height: 1.5;
}

.k-perm-check {
  display: inline-flex;
  margin-top: 2px;
  color: var(--k-accent);
  visibility: hidden;
  flex: 0 0 auto;
}

.k-perm-check .k-ic {
  width: 14px;
  height: 14px;
}

.k-perm-item[data-active="true"] .k-perm-check { visibility: visible; }
.k-perm-item[data-active="true"] { background: var(--k-bg-soft); }

/* ---------------- 历史会话抽屉 ---------------- */

.k-drawer {
  position: absolute;
  inset: 0;
  z-index: 5;
  background: rgba(15, 23, 42, 0.32);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease;
}

.k-drawer[hidden] { display: none; }

.k-drawer[data-open="true"] {
  opacity: 1;
  pointer-events: auto;
}

.k-drawer-panel {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 84%;
  max-width: 320px;
  display: flex;
  flex-direction: column;
  background: var(--k-bg-elev);
  border-right: 1px solid var(--k-border);
  transform: translateX(-100%);
  transition: transform 0.24s cubic-bezier(0.22, 0.61, 0.36, 1);
}

.k-drawer[data-open="true"] .k-drawer-panel { transform: none; }

.k-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 10px;
  border-bottom: 1px solid var(--k-border);
  font-size: 13px;
  font-weight: 600;
}

.k-drawer-list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.k-thread {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  cursor: pointer;
  text-align: left;
  font-family: var(--k-font);
  color: var(--k-text);
}

.k-thread:hover { background: var(--k-bg-soft); }

.k-thread[data-active="true"] {
  background: var(--k-accent-soft);
  border-color: var(--k-accent);
}

.k-thread-title {
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.k-thread-sub {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 10.5px;
  color: var(--k-text-faint);
}

.k-thread-actions {
  display: flex;
  gap: 4px;
  margin-left: auto;
}

.k-thread-action {
  margin: 0;
  padding: 1px 6px;
  border: 1px solid var(--k-border-strong);
  border-radius: 5px;
  background: var(--k-bg);
  color: var(--k-text-dim);
  font-family: var(--k-font);
  font-size: 10px;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease;
}

.k-thread:hover .k-thread-action,
.k-thread:focus-within .k-thread-action { opacity: 1; }

.k-thread-action:hover {
  color: var(--k-accent);
  border-color: var(--k-accent);
}

.k-thread-rename {
  width: 100%;
  padding: 2px 6px;
  border: 1px solid var(--k-accent);
  border-radius: 6px;
  background: var(--k-bg);
  color: var(--k-text);
  font-family: var(--k-font);
  font-size: 12.5px;
  outline: none;
}

.k-drawer-foot {
  padding: 8px 12px;
  border-top: 1px solid var(--k-border);
  font-size: 10.5px;
  color: var(--k-text-faint);
  line-height: 1.5;
}

/* ---------------- 划词工具条（Kimi 同款胶囊） ---------------- */

.k-bubble-bar {
  position: absolute;
  z-index: 2147483647;
  display: none;
  align-items: center;
  gap: 1px;
  padding: 4px;
  border: 1px solid var(--k-border, rgba(15, 23, 42, 0.10));
  border-radius: 12px;
  background: var(--k-bg-elev, #ffffff);
  box-shadow: var(--k-shadow-soft, 0 6px 24px rgba(15, 23, 42, 0.14));
  pointer-events: auto;
  font-family: var(--k-font, sans-serif);
}

.k-bubble-bar[data-visible="true"] { display: flex; }

.k-bubble-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin: 0;
  padding: 5px 9px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--k-text, #1a1a1e);
  font-family: var(--k-font, sans-serif);
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
}

.k-bubble-btn .k-ic {
  width: 14px;
  height: 14px;
  color: var(--k-text-dim, #63636b);
}

.k-bubble-btn:hover {
  background: var(--k-bg-soft, #f5f5f6);
}

.k-bubble-btn:focus-visible {
  outline: 2px solid var(--k-accent);
  outline-offset: -2px;
}

.k-bubble-sep {
  width: 1px;
  height: 16px;
  margin: 0 3px;
  background: var(--k-border-strong, rgba(15, 23, 42, 0.15));
  flex: 0 0 auto;
}

.k-bubble-ask {
  color: var(--k-accent, #3d6dff);
  font-weight: 600;
}

.k-bubble-ask:hover {
  background: var(--k-accent-soft, rgba(61, 109, 255, 0.10));
}

.k-bubble-ask-logo {
  display: inline-flex;
  color: var(--k-accent, #3d6dff);
}

.k-bubble-ask-logo .k-ic {
  width: 14px;
  height: 14px;
  color: inherit;
}

/* ---------------- 小屏适配 / 无障碍 ---------------- */

@media (max-width: 480px) {
  .k-panel {
    top: 8px;
    bottom: 8px;
    right: 8px;
    width: calc(100vw - 16px);
  }

  .k-model-pop,
  .k-tab-pop { max-height: 300px; }

  .k-model-list,
  .k-tab-list { max-height: 150px; }
}

@media (prefers-reduced-motion: reduce) {
  .k-panel,
  .k-launcher,
  .k-drawer,
  .k-drawer-panel,
  .k-icon-btn,
  .k-tool-btn,
  .k-suggest,
  .k-send,
  .k-stop {
    transition: none;
  }
  .k-cursor::after,
  .k-thinking::before {
    animation: none;
  }
}
`;