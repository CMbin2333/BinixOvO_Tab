/* BinixOvO Tab · js/core.js —— 职责：通用工具函数（DOM 选择、HTML 转义、唯一 ID）、轻提示 toast
 * 依赖：无 ｜ 暴露：window.Binix.utils / window.Binix.toast ｜ 说明：传统 script 全局作用域共享（非 ES Module），可直接 file:// 双击运行 */

/* ================= 构建版本 ================= */
/* 用于确认浏览器实际加载的是最新脚本（index.html 的 css/js 引用均带 ?v= 同值版本号）。
 * 设置面板「设置」标题右侧会显示该版本；控制台可直接查询 window.BINIX_BUILD */
var BINIX_BUILD = '2026.11.29b';
window.BINIX_BUILD = BINIX_BUILD;

/* ================= utils ================= */
function $(s, r){ return (r || document).querySelector(s); }
function $$(s, r){ return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function esc(s){
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

/* ================= toast ================= */
var toastTimer = null;
function toast(msg, action, onAction){
  var el = $('#toast');
  el.innerHTML = '';
  var span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);
  if (action) {
    var b = document.createElement('button');
    b.className = 'toast-btn';
    b.textContent = action;
    b.addEventListener('click', function(){ el.classList.remove('show'); if (onAction) onAction(); });
    el.appendChild(b);
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ el.classList.remove('show'); }, action ? 6000 : 2600);
}

/* ---- 命名空间登记（便于调试与外部扩展） ---- */
window.Binix = window.Binix || {};
window.Binix.utils = { '$': $, '$$': $$, esc: esc, uid: uid, toast: toast };

