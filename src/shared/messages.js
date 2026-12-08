// 消息协议常量：内容脚本 ↔ 后台 Service Worker 之间共用。
// 只用字符串常量，方便排查（DevTools 里能直接看出类型）。

/** 一次性消息（chrome.runtime.sendMessage / chrome.tabs.sendMessage） */
export const MSG = Object.freeze({
  /** 内容脚本 → 后台：读取当前配置 */
  GET_CONFIG: 'getConfig',
  /** 选项页 → 后台：用给定参数做一次连通性测试 */
  TEST_CONNECTION: 'testConnection',
  /** 内容脚本 → 后台：打开选项页 */
  OPEN_OPTIONS: 'openOptions',
  /** 后台 → 内容脚本：切换侧边栏展开状态（工具栏点击 / 快捷键） */
  TOGGLE_PANEL: 'togglePanel',
  /** 后台 → 内容脚本：强制展开侧边栏 */
  OPEN_PANEL: 'openPanel',
  /** 内容脚本 / 选项页 → 后台：拉取 GET {baseUrl}/models 模型列表 */
  LIST_MODELS: 'listModels',
  /** 内容脚本 → 后台：保存面板当前选择的模型（同时可保存自定义模型） */
  SET_MODEL: 'setModel',
  /** 内容脚本 → 后台：列出当前窗口的标签页（@ 选择器用） */
  LIST_TABS: 'listTabs',
  /** 内容脚本 → 后台：读取指定标签页的可读正文（附加标签页上下文用） */
  READ_TAB: 'readTab'
});

/** 长连接端口名：每个聊天请求独占一个 Port，流式回传 */
export const PORT_CHAT = 'ai-sidebar-chat';

/** 端口内部消息类型 */
export const PORT_MSG = Object.freeze({
  /** 内容脚本 → 后台：发起一次流式请求 { messages, model?, temperature? } */
  START: 'start',
  /** 内容脚本 → 后台：中止当前请求 */
  ABORT: 'abort',
  /** 内容脚本 → 后台：保活心跳（长流式请求期间防止 Service Worker 被回收） */
  PING: 'ping',
  /** 后台 → 内容脚本：增量文本 */
  DELTA: 'delta',
  /** 后台 → 内容脚本：正常结束（aborted=true 表示被主动中止） */
  DONE: 'done',
  /** 后台 → 内容脚本：错误 */
  ERROR: 'error'
});
