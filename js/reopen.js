/* BinixOvO Tab · js/reopen.js —— 「恢复关闭的网页」入口（V1.3.3；V1.3.5 收敛为单次恢复）
 * 职责：#restoreClosed 恢复最近一次关闭的标签页/窗口（等价 Ctrl+Shift+T）。
 * V1.3.5：按用户要求移除「恢复全部最近关闭的网页」按钮 #restoreClosedAll，并同步清理其点击绑定、
 *       chrome.sessions.getRecentlyClosed 批量恢复逻辑（restoreAll / callRecent / idOf）与常量
 *       （BTN_ALL / MAX）；单次恢复的功能与提示文案完全保持不变。
 * 依赖：core.js 的 toast（轻提示，core 已挂到 window.Binix.utils.toast）；DOM 由 index.html 的
 *       「分类」标题行右侧 .cat-head-ops 提供，本脚本在 body 底部执行，节点必已存在。
 * 降级：运行环境没有 chrome.sessions（非扩展环境 / 权限未授予）、没有可恢复记录、或调用报错时，
 *       一律用 toast 提示并把按钮恢复可用，绝不抛出异常；重复点击用 busy 标记挡住。
 * 说明：不改动任何收纳/分类数据，也不触碰 localStorage，仅调用浏览器会话接口。 */
(function(){
  'use strict';

  var BTN_ONE = 'restoreClosed';
  var BUSY_MS = 800;       /* 单次操作的最小间隔，避免连点触发大量恢复 */

  var busyAt = 0;

  function $(id){ return document.getElementById(id); }

  /* toast 兜底：优先 core.js 暴露的 Binix.utils.toast，其次全局 toast，最后静默 */
  function tip(msg){
    try {
      if (window.Binix && window.Binix.utils && typeof window.Binix.utils.toast === 'function'){
        window.Binix.utils.toast(msg);
        return;
      }
      if (typeof window.toast === 'function'){ window.toast(msg); return; }
    } catch (e) {}
  }

  function apiOn(){
    try {
      return !!(window.chrome && chrome.sessions &&
        typeof chrome.sessions.restore === 'function');
    } catch (e) { return false; }
  }

  function errOf(){
    try { return (window.chrome && chrome.runtime && chrome.runtime.lastError) || null; } catch (e) { return null; }
  }

  function guardBusy(){
    var now = Date.now();
    if (now - busyAt < BUSY_MS) return false;
    busyAt = now;
    return true;
  }

  /* 调用 chrome.sessions.restore：同时兼容回调式与 Promise 式返回，并加超时兜底，
     保证无论哪种环境回调恰好触发一次 */
  function callRestore(sessionId, cb){
    var settled = false;
    function settle(ok, sess){
      if (settled) return;
      settled = true;
      cb(ok, sess || null);
    }
    var ret;
    try {
      if (typeof sessionId === 'string' && sessionId){
        ret = chrome.sessions.restore(sessionId, function(sess){
          if (errOf() || !sess) settle(false, null); else settle(true, sess);
        });
      } else {
        ret = chrome.sessions.restore(function(sess){
          if (errOf() || !sess) settle(false, null); else settle(true, sess);
        });
      }
    } catch (e) {
      settle(false, null);
      return;
    }
    if (ret && typeof ret.then === 'function'){
      ret.then(function(sess){
        if (sess) settle(true, sess); else settle(false, null);
      }, function(){ settle(false, null); });
    }
    setTimeout(function(){ settle(false, null); }, 3000);
  }

  function titleOf(sess){
    try {
      if (sess && sess.tab && sess.tab.title) return String(sess.tab.title).slice(0, 40);
      if (sess && sess.window && sess.window.tabs && sess.window.tabs.length){
        return '窗口（' + sess.window.tabs.length + ' 个标签页）';
      }
    } catch (e) {}
    return '';
  }

  /* 「恢复上次关闭的网页」：不传 sessionId，由浏览器自行恢复最近一条关闭记录（等价 Ctrl+Shift+T） */
  function restoreLast(){
    if (!apiOn()){
      tip('当前环境不支持会话恢复（需在 Chrome 扩展中运行）');
      return;
    }
    if (!guardBusy()) return;
    callRestore('', function(ok, sess){
      if (ok){
        var t = titleOf(sess);
        tip(t ? ('已恢复：' + t) : '已恢复上次关闭的网页');
      } else {
        tip('没有可恢复的网页（或已被浏览器清理）');
      }
    });
  }

  function bind(){
    var one = $(BTN_ONE);
    if (one){
      one.addEventListener('click', function(e){ e.preventDefault(); restoreLast(); });
      if (!one.getAttribute('title')) one.setAttribute('title', '恢复上次关闭的网页（Ctrl+Shift+T）');
      if (!one.getAttribute('aria-label')) one.setAttribute('aria-label', '恢复上次关闭的网页');
    }
  }

  /* 对外暴露，便于调试与后续脚本复用（与 Binix.collect / Binix.history 同风格） */
  try {
    window.Binix = window.Binix || {};
    window.Binix.reopen = { restoreLast: restoreLast, apiOn: apiOn, bind: bind };
  } catch (e) {}

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
