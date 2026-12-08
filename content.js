// AI 侧边栏 —— 内容脚本引导程序（经典脚本）
//
// Chrome / Edge 的内容脚本只能以经典脚本注入，不能直接写 import 语句，
// 因此这里只做一件事：动态 import 真正的 ES Module 入口 src/content/main.js，
// 该文件已声明在 manifest 的 web_accessible_resources 里。
//
// 这个文件必须保持"零依赖、零副作用"：任何异常都只打一条警告。

(function bootstrapAiSidebar() {
  'use strict';

  var FLAG = '__aiSidebarBootstrap';
  if (window[FLAG]) return;
  window[FLAG] = true;

  function warn(error, stage) {
    try {
      var detail = error && error.message ? error.message : String(error);
      console.warn('[AI 侧边栏] ' + (stage || '内容脚本加载失败') + '：' + detail);
    } catch (_) {
      // 忽略
    }
  }

  function start() {
    try {
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
        // 扩展已被卸载 / 重新加载，旧的内容脚本不应再工作
        return;
      }
      var moduleUrl = chrome.runtime.getURL('src/content/main.js');
      import(moduleUrl)
        .then(function (mod) {
          if (!mod || typeof mod.boot !== 'function') {
            warn(new Error('模块缺少 boot 导出'), '内容脚本加载失败');
            return;
          }
          return mod.boot().then(function (instance) {
            if (!instance) {
              // boot() 在挂载点缺失等场景会返回 null；允许下次注入重试，而不是永久短路。
              window[FLAG] = false;
              warn(new Error('页面尚未具备可挂载的节点'), '侧边栏初始化未完成');
            }
            return instance;
          });
        })
        .catch(function (error) {
          warn(error, '侧边栏模块加载失败');
          // 失败必须放开标志位：否则再次注入（点工具栏图标）会被第 13 行直接挡掉，
          // 整个扩展在这一页就永久失效了。
          window[FLAG] = false;
        });
    } catch (error) {
      window[FLAG] = false;
      warn(error, '内容脚本启动失败');
    }
  }

  try {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
      start();
    }
  } catch (error) {
    warn(error, '内容脚本初始化失败');
  }
})();
