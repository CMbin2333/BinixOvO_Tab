/* BinixOvO Tab · js/zen-scroll.js —— 简洁模式「最近点击 / 经常访问」磁贴区滚动（V1.3.0）
 * 职责：① 磁贴区不再是固定 6 个的静态网格，超出可视高度后可滚动查看全部（滚轮 / 触控板 / 拖拽）；
 *       ② 两端边缘渐隐提示（data-fade 四态：tb / t / b / none，由滚动位置实时计算）；
 *       ③ 键盘可达：聚焦任一磁贴后 ↑ / ↓ / PageUp / PageDown / Home / End 滚动容器；
 *       ④ 减少动效偏好下取消平滑滚动；⑤ 磁贴点击行为不变（仍由原 <a target=_blank> 直接打开）。
 * 依赖：无（只操作 DOM 与类名 / 属性），在 app.js 之后加载。
 * 说明：磁贴内容由 app.js 的 zenRenderTiles 渲染，本模块只负责滚动手感与边缘提示，不参与数据与排序。 */
(function(){
  'use strict';

  var MIN_FADE = 2;       /* 距边缘小于该像素即视为「到顶 / 到底」 */
  var DRAG_PX = 6;        /* 拖拽滚动判定阈值：超过该位移视为拖拽，不再触发磁贴点击 */
  var STEP_PX = 68;       /* 方向键单步滚动量 */

  var el = null;
  var st = { down: false, y0: 0, top0: 0, drag: false, swallowClick: 0 };
  var mo = null;
  var bound = false;

  function getBox(){
    if (!el || !el.isConnected) el = document.getElementById('zenTiles');
    return el;
  }

  function paint(){
    var b = getBox();
    if (!b) return;
    var sh = b.scrollHeight, ch = b.clientHeight, top = b.scrollTop;
    var up = top > MIN_FADE;
    var down = sh - ch - top > MIN_FADE;
    var v = up && down ? 'tb' : (up ? 't' : (down ? 'b' : 'none'));
    if (b.getAttribute('data-fade') !== v) b.setAttribute('data-fade', v);
    if ((up || down) && b.getAttribute('data-scroll') !== '1') b.setAttribute('data-scroll', '1');
    else if (!up && !down && b.getAttribute('data-scroll') !== '0') b.setAttribute('data-scroll', '0');
  }

  function onDown(e){
    var b = getBox();
    if (!b) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (b.scrollHeight <= b.clientHeight + 2) return;   /* 不可滚动时不接管手势 */
    st.down = true;
    st.drag = false;
    st.y0 = e.clientY;
    st.top0 = b.scrollTop;
  }

  function onMove(e){
    var b = getBox();
    if (!b || !st.down) return;
    var dy = e.clientY - st.y0;
    if (!st.drag && Math.abs(dy) < DRAG_PX) return;
    if (!st.drag){
      st.drag = true;
      b.classList.add('zen-grabbing');
      try { if (b.setPointerCapture && e.pointerId !== undefined) b.setPointerCapture(e.pointerId); } catch (err) {}
    }
    b.scrollTop = st.top0 - dy;
    if (e.cancelable) e.preventDefault();
  }

  function onUp(){
    var b = getBox();
    st.down = false;
    if (!b) { st.drag = false; return; }
    if (st.drag){
      b.classList.remove('zen-grabbing');
      st.swallowClick = Date.now();   /* 拖拽结束后吞掉紧随其后的这次 click，避免误开链接 */
    }
    st.drag = false;
    paint();
  }

  function onClick(e){
    if (!st.swallowClick) return;
    if (Date.now() - st.swallowClick > 260) { st.swallowClick = 0; return; }
    st.swallowClick = 0;
    var b = getBox();
    if (b && b.contains(e.target)){
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function onKey(e){
    var b = getBox();
    if (!b) return;
    if (b.scrollHeight <= b.clientHeight + 2) return;   /* 不溢出时把按键交给页面默认行为 */
    var step = 0;
    var k = e.key;
    if (k === 'ArrowDown') step = STEP_PX;
    else if (k === 'ArrowUp') step = -STEP_PX;
    else if (k === 'PageDown') step = Math.round(b.clientHeight * 0.9);
    else if (k === 'PageUp') step = -Math.round(b.clientHeight * 0.9);
    else if (k === 'Home') { e.preventDefault(); b.scrollTop = 0; paint(); return; }
    else if (k === 'End') { e.preventDefault(); b.scrollTop = b.scrollHeight; paint(); return; }
    if (!step) return;
    e.preventDefault();
    b.scrollTop = b.scrollTop + step;
    paint();
  }

  function reset(){
    var b = getBox();
    if (!b) return;
    b.scrollTop = 0;
    paint();
  }

  function bind(){
    var b = getBox();
    if (!b) return;
    b.addEventListener('scroll', paint, { passive: true });
    b.addEventListener('pointerdown', onDown, { passive: true });
    b.addEventListener('pointermove', onMove, { passive: false });
    b.addEventListener('pointerup', onUp, { passive: true });
    b.addEventListener('pointercancel', onUp, { passive: true });
    b.addEventListener('pointerleave', function(){ if (!st.drag) st.down = false; });
    b.addEventListener('click', onClick, true);
    b.addEventListener('keydown', onKey);
    window.addEventListener('resize', paint, { passive: true });
    /* 磁贴重渲染（简洁模式进入 / 历史数据回填 / 退出清空）后重算边缘提示，并把滚动位置归零 */
    if (window.MutationObserver){
      try {
        mo = new MutationObserver(function(){ reset(); });
        mo.observe(b, { childList: true });
      } catch (e) {}
    }
    paint();
  }

  function init(){
    if (bound) return;
    var b = getBox();
    if (!b) return;
    bound = true;
    bind();
    setTimeout(paint, 360);      /* 简洁模式进场动画结束后再校一次（高度在动画期间会变） */
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.Binix = window.Binix || {};
  window.Binix.zenScroll = {
    init: init,
    refresh: paint,
    reset: reset,
    info: function(){
      var b = getBox();
      return {
        key: 'zenTiles', fade: b ? b.getAttribute('data-fade') : null,
        scroll: b ? { top: b.scrollTop, h: b.clientHeight, sh: b.scrollHeight } : null,
        minFade: MIN_FADE, dragPx: DRAG_PX, step: STEP_PX
      };
    }
  };
})();
