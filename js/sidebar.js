/* BinixOvO Tab · js/sidebar.js —— 左侧栏「收起 / 自动滑出」（V1.3.0）
 * 职责：① 用户可自由收起或展开左侧栏，选择写入独立存储键持久化；② 收起后把鼠标移到左侧边缘
 *       或侧栏区域，侧栏自动滑出（peek），移出后延时收回；③ 键盘可达（Alt+B 切换、Esc 收回）；
 *       ④ 窄屏（≤900px，侧栏为顶部横条）改为点击右上角悬浮按钮展开；⑤ 简洁模式与减少动效偏好下同样可用。
 * 依赖：core.js（toast，可选）；对外暴露 window.Binix.side。
 * 设计要点：
 *   - 收起只切 body.side-col，侧栏转 position:fixed 脱离栅格，主区一次成型占满（不做列宽过渡，
 *     避免过渡期间主区宽度连续变化造成磁贴逐帧重排抖动）；
 *   - 自动滑出只改 transform/opacity，不改变栅格与主区尺寸，因此不会推挤主内容；
 *   - 存储键 'binixovo.tab.side.v1' 与主状态键 binixovo.tab.v1、简洁模式键 binixovo.tab.zen.v1 互不干扰。 */
(function(){
  'use strict';

  var KEY = 'binixovo.tab.side.v1';   /* { c: 0|1 收起态, a: 0|1 自动滑出开关 } */
  var EDGE_PX = 12;                   /* 左边缘触发热区宽度（px） */
  var OUT_DELAY = 420;                /* 鼠标移出后延时收回（ms），留出「移过去点一下」的缓冲 */
  var LEAVE_GAP = 22;                 /* 收回判定的右边界余量（px），防止边界抖动反复进出 */
  var NARROW_MQ = '(max-width:900px)';
  var SIDE_W = 216;

  var st = { c: 0, a: 1 };
  var peek = false;
  var outTimer = 0;
  var mqNarrow = null;
  var bound = false;
  var rafId = 0;
  var pendingX = -1;

  function el(id){ return document.getElementById(id); }
  function body(){ return document.body; }
  function hasCls(name){ var b = body(); return !!(b && b.classList && b.classList.contains(name)); }

  /* 简洁模式（含动画期的 zen-lay）里侧栏本身是隐藏的，自动滑出无意义，直接不触发 */
  function zenBusy(){ return hasCls('zen') || hasCls('zen-lay'); }
  function isNarrow(){ return mqNarrow ? !!mqNarrow.matches : (window.innerWidth <= 900); }
  function say(msg){
    try { if (typeof toast === 'function') toast(msg); } catch (e) {}
  }

  function read(){
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var o = JSON.parse(raw);
      if (o && typeof o === 'object'){
        st.c = o.c ? 1 : 0;
        st.a = (o.a === 0 || o.a === false) ? 0 : 1;
      }
    } catch (e) {}
  }
  function save(){
    try { localStorage.setItem(KEY, JSON.stringify({ c: st.c, a: st.a })); } catch (e) {}
  }

  /* 把状态同步到 DOM：类名 + 按钮文案/aria + 两个入口（左边缘热区、窄屏悬浮按钮）显隐 */
  function syncUi(){
    var b = body();
    if (!b) return;
    if (!st.c) peek = false;
    b.classList.toggle('side-col', !!st.c);
    b.classList.toggle('side-peek', !!peek);

    var btn = el('sideToggle');
    if (btn){
      btn.setAttribute('aria-expanded', st.c ? 'false' : 'true');
      btn.setAttribute('aria-label', st.c ? '固定展开侧栏' : '收起侧栏');
      btn.title = st.c
        ? '把侧栏固定回常驻显示（Alt+B）'
        : '收起侧栏，鼠标移到左侧边缘可自动滑出（Alt+B）';
    }
    var tx = el('sideToggleTx');
    if (tx) tx.textContent = st.c ? '固定展开' : '收起侧栏';

    var edge = el('sideEdge');
    if (edge) edge.setAttribute('aria-hidden', st.c ? 'false' : 'true');
    var mini = el('sideMini');
    if (mini) mini.setAttribute('aria-hidden', st.c ? 'false' : 'true');
  }

  function peekOn(){
    if (!st.c || !st.a || zenBusy() || isNarrow()) return;
    if (outTimer){ clearTimeout(outTimer); outTimer = 0; }
    if (peek) return;
    peek = true;
    syncUi();
  }
  function peekOff(now){
    if (!peek) return;
    if (outTimer){ clearTimeout(outTimer); outTimer = 0; }
    if (now){
      peek = false;
      syncUi();
      return;
    }
    outTimer = setTimeout(function(){
      outTimer = 0;
      peek = false;
      syncUi();
    }, OUT_DELAY);
  }

  function setCollapsed(v, quiet){
    var want = v ? 1 : 0;
    if (st.c === want){
      if (!want) peekOff(true);
      syncUi();
      return;
    }
    st.c = want;
    peek = false;
    save();
    syncUi();
    if (quiet) return;
    if (want) say('侧栏已收起，鼠标移到左侧边缘可自动滑出');
    else say('侧栏已固定展开');
  }
  function toggle(){ setCollapsed(!st.c); }

  function onMove(e){
    if (!st.c || isNarrow() || zenBusy()) return;
    pendingX = e.clientX;
    if (rafId) return;
    rafId = (window.requestAnimationFrame || function(fn){ return setTimeout(fn, 16); })(function(){
      rafId = 0;
      var x = pendingX;
      if (x < 0) return;
      if (peek){
        var sb = document.querySelector('.sidebar');
        var right = SIDE_W;
        if (sb){
          var r = sb.getBoundingClientRect();
          if (r.width) right = r.left + r.width;
        }
        if (x > right + LEAVE_GAP) peekOff(false);
        return;
      }
      if (x <= EDGE_PX) peekOn();
    });
  }

  function onKey(e){
    if (!e) return;
    if (e.key === 'Escape' && peek){ peekOff(true); return; }
    if ((e.altKey || e.metaKey) && !e.ctrlKey && !e.shiftKey && (e.key === 'b' || e.key === 'B')){
      var t = e.target;
      var tag = t && t.tagName ? String(t.tagName).toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || (t && t.isContentEditable)) return;
      e.preventDefault();
      toggle();
    }
  }

  function onMq(){ if (isNarrow()) peekOff(true); syncUi(); }

  function bind(){
    var edge = el('sideEdge');
    if (edge){
      edge.addEventListener('mouseenter', function(){ peekOn(); });
      edge.addEventListener('focus', function(){ peekOn(); });
      edge.addEventListener('click', function(){ peekOn(); });
      edge.addEventListener('keydown', function(e){
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar'){
          e.preventDefault();
          peekOn();
        }
      });
    }
    var sb = document.querySelector('.sidebar');
    if (sb){
      sb.addEventListener('mouseenter', function(){ if (st.c) peekOn(); });
      sb.addEventListener('mouseleave', function(){ if (peek) peekOff(false); });
    }
    var btn = el('sideToggle');
    if (btn) btn.addEventListener('click', function(){ toggle(); });
    var mini = el('sideMini');
    if (mini) mini.addEventListener('click', function(){ setCollapsed(false); });

    document.addEventListener('mousemove', onMove, { passive: true });
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', function(){ if (isNarrow()) peekOff(true); }, { passive: true });
    /* 简洁模式进入/退出会改 body 的 class，收起态在简洁模式里不再自动滑出 */
    if (window.MutationObserver){
      try {
        new MutationObserver(function(){ if (zenBusy() && peek) peekOff(true); })
          .observe(body(), { attributes: true, attributeFilter: ['class'] });
      } catch (e) {}
    }
  }

  function init(){
    read();
    try {
      mqNarrow = window.matchMedia(NARROW_MQ);
      if (mqNarrow.addEventListener) mqNarrow.addEventListener('change', onMq);
      else if (mqNarrow.addListener) mqNarrow.addListener(onMq);
    } catch (e) {}
    syncUi();
    if (bound) return;
    bound = true;
    bind();
  }

  /* 首帧就带上收起态，避免「先铺开 216px 再消失」的闪烁：脚本位于 body 末尾，body 已存在 */
  try {
    read();
    if (document.body && st.c) document.body.classList.add('side-col');
  } catch (e) {}

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.Binix = window.Binix || {};
  window.Binix.side = {
    init: init,
    toggle: toggle,
    setCollapsed: function(v){ setCollapsed(v); },
    setAuto: function(v){ st.a = v ? 1 : 0; save(); syncUi(); },
    isCollapsed: function(){ return !!st.c; },
    isPeek: function(){ return !!peek; },
    peekOn: peekOn,
    peekOff: function(now){ peekOff(now === undefined ? true : !!now); },
    key: KEY,
    glove: function(){
      return { key: KEY, edge: EDGE_PX, delay: OUT_DELAY, leaveGap: LEAVE_GAP, narrow: isNarrow(), auto: !!st.a };
    }
  };
})();
