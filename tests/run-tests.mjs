// 纯逻辑单元测试（Node 直接运行，不依赖浏览器）：
//   node tests/run-tests.mjs
// 覆盖：多模态消息组装、附件清洗、权限模式、配置规范化。

import assert from 'node:assert/strict';

const modules = [
  '../src/shared/config.js',
  '../src/shared/messages.js',
  '../src/shared/models.js',
  '../src/shared/prompts.js',
  '../src/shared/sse.js',
  '../src/shared/text.js',
  '../src/content/icons.js',
  '../src/content/attachments.js',
  '../src/content/store.js',
  '../src/content/markdown.js',
  '../src/content/page-text.js',
  '../src/content/selection.js',
  '../src/content/styles.js',
  '../src/content/ui.js',
  '../src/content/main.js',
  '../background.js'
];

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (error) {
    failed += 1;
    console.error('FAIL  ' + name + '\n      ' + (error && error.message ? error.message : error));
  }
}

console.log('== 模块导入（语法 + 顶层无浏览器依赖）==');
for (const path of modules) {
  await import(path);
  test('import ' + path, () => assert.ok(true));
}

const { composeMessages, buildTabContextBlock, buildFileContextBlock, hasAttachmentPayload } = await import('../src/shared/prompts.js');
const { sanitizeAttachments, normalizeThreads, appendMessage, createThread } = await import('../src/content/store.js');
const { normalizePermissionMode, PERMISSION_MODES, normalizeConfig, LIMITS } = await import('../src/shared/config.js');

console.log('== composeMessages ==');

test('纯文本历史 + system + pageBlock 挂到最后一条用户消息', () => {
  const messages = composeMessages(
    [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '你好！' },
      { role: 'user', content: '总结' }
    ],
    { systemPrompt: 'SYS', pageBlock: 'PAGE' }
  );
  assert.equal(messages[0].role, 'system');
  assert.equal(messages[3].content, '总结\n\nPAGE');
});

test('文本文件附件随消息发送', () => {
  const messages = composeMessages([
    { role: 'user', content: '看看这个文件', attachments: [{ kind: 'file', name: 'a.txt', text: '文件正文' }] }
  ]);
  assert.ok(messages[0].content.includes('【文件内容开始】'));
  assert.ok(messages[0].content.includes('文件名：a.txt'));
  assert.ok(messages[0].content.includes('文件正文'));
});

test('图片只随最后一条用户消息，且为多段 content', () => {
  const img = 'data:image/png;base64,AAAA';
  const messages = composeMessages([
    { role: 'user', content: '第一张', attachments: [{ kind: 'image', name: '1.png', dataUrl: img }] },
    { role: 'assistant', content: '收到' },
    { role: 'user', content: '第二张', attachments: [{ kind: 'image', name: '2.png', dataUrl: img }] }
  ]);
  assert.equal(typeof messages[0].content, 'string'); // 历史图片不重发
  assert.ok(Array.isArray(messages[2].content));
  assert.equal(messages[2].content[0].type, 'text');
  assert.equal(messages[2].content[1].image_url.url, img);
});

test('空文本 + 图片附件也可发送', () => {
  const messages = composeMessages([
    { role: 'user', content: '', attachments: [{ kind: 'image', name: 'x.png', dataUrl: 'data:image/png;base64,AA' }] }
  ]);
  assert.equal(messages.length, 1);
  assert.ok(Array.isArray(messages[0].content));
});

test('引用附件包进【选中内容】分隔符', () => {
  const messages = composeMessages([
    { role: 'user', content: '这是什么意思', attachments: [{ kind: 'quote', text: '选中文字' }] }
  ]);
  assert.ok(messages[0].content.includes('【选中内容开始】'));
  assert.ok(messages[0].content.includes('选中文字'));
});

test('历史标签页只保留引用，正文走 pageBlock', () => {
  const tab = { kind: 'tab', title: '示例页', url: 'https://example.com', tabId: 1 };
  const messages = composeMessages(
    [
      { role: 'user', content: '对比', attachments: [tab] },
      { role: 'assistant', content: '好' },
      { role: 'user', content: '继续', attachments: [tab] }
    ],
    { pageBlock: buildTabContextBlock({ title: '示例页', url: 'https://example.com', text: '标签页正文' }) }
  );
  assert.ok(messages[0].content.includes('【引用标签页】'));
  assert.ok(!messages[2].content.includes('【引用标签页】'));
  assert.ok(messages[2].content.includes('【标签页内容开始】'));
  assert.ok(messages[2].content.includes('标签页正文'));
});

test('pageBlock 与图片共存时挂到 text 段', () => {
  const messages = composeMessages(
    [{ role: 'user', content: '看图', attachments: [{ kind: 'image', name: 'a', dataUrl: 'data:image/png;base64,AA' }] }],
    { pageBlock: 'PAGE' }
  );
  assert.ok(messages[0].content[0].text.endsWith('PAGE'));
});

test('空历史返回仅 system', () => {
  assert.deepEqual(composeMessages([], { systemPrompt: 'S' }), [{ role: 'system', content: 'S' }]);
});

console.log('== 附件清洗 / 持久化 ==');

test('sanitizeAttachments 丢弃非法项、限制数量', () => {
  const list = [];
  for (let i = 0; i < 10; i += 1) list.push({ kind: 'file', name: 'f' + i, text: '内容' + i });
  for (let i = 0; i < 10; i += 1) list.push({ kind: 'tab', title: 't' + i, url: 'https://e.com/' + i, tabId: i });
  list.push({ kind: 'image', name: 'bad', dataUrl: 'javascript:alert(1)' });
  list.push({ kind: 'quote', text: '引用一' });
  list.push({ kind: 'quote', text: '引用二' });
  const cleaned = sanitizeAttachments(list);
  assert.equal(cleaned.filter((x) => x.kind === 'file').length, LIMITS.MAX_FILE_ATTACHMENTS);
  assert.equal(cleaned.filter((x) => x.kind === 'tab').length, LIMITS.MAX_TAB_ATTACHMENTS);
  assert.equal(cleaned.filter((x) => x.kind === 'image').length, 0);
  assert.equal(cleaned.filter((x) => x.kind === 'quote').length, 1);
});

test('文件文本截断到 MAX_FILE_CHARS', () => {
  const long = '字'.repeat(LIMITS.MAX_FILE_CHARS + 500);
  const cleaned = sanitizeAttachments([{ kind: 'file', name: 'long.txt', text: long }]);
  assert.equal(cleaned[0].text.length, LIMITS.MAX_FILE_CHARS);
});

test('标签页正文不落盘', () => {
  const cleaned = sanitizeAttachments([{ kind: 'tab', title: 't', url: 'https://e.com', tabId: 3, text: '不该保存' }]);
  assert.ok(!('text' in cleaned[0]));
  assert.equal(cleaned[0].tabId, 3);
});

test('appendMessage 保留附件并派生标题', () => {
  const thread = createThread();
  appendMessage(thread, { role: 'user', content: '', attachments: [{ kind: 'tab', title: '标签页标题', url: 'https://e.com', tabId: 1 }] });
  assert.equal(thread.messages[0].attachments.length, 1);
  assert.ok(thread.title.includes('标签页标题'));
});

test('normalizeThreads 保留附件结构', () => {
  const threads = normalizeThreads([
    { id: 't1', title: 'x', createdAt: 1, updatedAt: 2, messages: [{ role: 'user', content: 'q', attachments: [{ kind: 'quote', text: '引用' }] }] }
  ]);
  assert.equal(threads[0].messages[0].attachments[0].kind, 'quote');
});

console.log('== 权限模式 / 配置 ==');

test('权限模式规范化', () => {
  assert.equal(normalizePermissionMode('auto'), PERMISSION_MODES.AUTO);
  assert.equal(normalizePermissionMode('ask'), PERMISSION_MODES.ASK);
  assert.equal(normalizePermissionMode('whatever'), PERMISSION_MODES.ASK);
  assert.equal(normalizePermissionMode(undefined), PERMISSION_MODES.ASK);
});

test('normalizeConfig 不受新字段影响', () => {
  const config = normalizeConfig({ baseUrl: 'https://api.example.com/v1/', model: 'm' });
  assert.equal(config.baseUrl, 'https://api.example.com/v1');
  assert.equal(config.model, 'm');
});

test('hasAttachmentPayload', () => {
  assert.ok(hasAttachmentPayload([{ kind: 'quote', text: 'x' }]));
  assert.ok(hasAttachmentPayload([{ kind: 'tab', url: 'https://e.com' }]));
  assert.ok(!hasAttachmentPayload([{ kind: 'file', text: '  ' }]));
  assert.ok(!hasAttachmentPayload(null));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);