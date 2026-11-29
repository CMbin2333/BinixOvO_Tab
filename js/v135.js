/* BinixOvO Tab · js/v135.js —— V1.3.5 新增能力（独立文件，不改动既有脚本）
 * 职责：
 *   ① 空状态「使用热门网站预设包」：一键把 16 个常用站点写入磁贴（已存在网址自动跳过）
 *   ② 拖拽删除：拖起磁贴 / 侧栏分类时页面顶部浮出垃圾桶，指针进入热区盖子自动打开，
 *      松手即删除；取消或落在别处则合盖并隐藏。垃圾桶纯坐标判定（pointer-events:none），
 *      拖拽状态复位后再交还给既有排序逻辑，不干扰原有重排。
 *   ③ 删除生效时在垃圾桶处爆发礼花粒子（纯 DOM + CSS 动画，1.5s 后自行卸载，不留节点）
 * 依赖：core.js（$ / $$ / uid / toast）、storage.js（state / save）、
 *       tiles.js（render / deleteLink / deleteCatNow / normUrl / dragId / dragKind / catDragId / activeCat）
 *       以及 app.js 里既有的 HTML5 拖拽委托（本文件只读它的状态，不注册在 grid / cats 上）
 * 说明：本文件用到的全局变量均以 window.xxx 形式读写，避免与其它脚本的顶层 var 命名冲突。
 */
(function(){
  'use strict';

  if (window.__BINIX_V135_LOADED__) return;
  window.__BINIX_V135_LOADED__ = true;

  var NS = window.Binix = window.Binix || {};
  var D = document;

  /* ---------- 小工具 ---------- */
  function gv(name){ return window[name]; }
  function tip(msg, action, onAction){
    try { if (typeof window.toast === 'function') window.toast(msg, action, onAction); } catch (e) {}
  }
  function reRender(){
    try { if (typeof window.render === 'function') window.render(); } catch (e) {}
  }
  function persist(){
    try { if (typeof window.save === 'function') window.save(); } catch (e) {}
  }
  function one(sel, root){ return (root || D).querySelector(sel); }

  /* =======================================================================
   * ① 空状态「使用热门网站预设包」
   * V1.3.6：与设置面板「导入热门网站预设包」同一套实现：
   * 直接调用 js/scheme.js 的 importPreset()，数据源 js/preset-data.js（330 条 / 11 分类），
   * 不再自建第二套网址表与去重逻辑。
   * ===================================================================== */
  function bindPresetButton(){
    var btn = one('#emptyPreset');
    if (!btn || btn.getAttribute('data-v135-bound') === '1') return;
    btn.setAttribute('data-v135-bound', '1');
    btn.addEventListener('click', function(e){
      e.preventDefault();
      var s = (window.Binix && window.Binix.scheme) ? window.Binix.scheme : null;
      if (!s || typeof s.importPreset !== 'function') { tip('预设包组件尚未就绪，请刷新页面后重试'); return; }
      try { s.importPreset(); }
      catch (err) { tip('导入热门网站预设包失败，请重试'); }
    });
  }

  /* =======================================================================
   * ② 拖拽删除：顶部垃圾桶
   * ===================================================================== */
  var BIN_SVG =
    '<svg class="bin-svg" viewBox="0 0 64 76" aria-hidden="true">' +
      '<g class="bin-lid">' +
        '<rect class="bin-lid-top" x="21" y="2" width="22" height="7" rx="3.5"/>' +
        '<rect class="bin-lid-bar" x="6" y="10" width="52" height="9" rx="4.5"/>' +
      '</g>' +
      '<path class="bin-can" d="M12 24 h40 l-4.4 43.2 a7 7 0 0 1 -7 6.3 h-17.2 a7 7 0 0 1 -7 -6.3 z"/>' +
      '<g class="bin-ribs"><path d="M25 34 v28"/><path d="M39 34 v28"/></g>' +
    '</svg>';

  var binEl = null;        /* 容器 */
  var binBody = null;      /* 卡片本体（热区按其外接矩形判定） */
  var binLabel = null;
  var binShown = false;
  var binKind = null;      /* 'link' | 'cat' */
  var lidOpened = false;
  var binWatch = null;

  function ensureBin(){
    if (binEl && binEl.parentNode) return binEl;
    binEl = D.createElement('div');
    binEl.id = 'dragBin';
    binEl.className = 'drag-bin';
    binEl.setAttribute('aria-hidden', 'true');
    binEl.innerHTML = '<div class="drag-bin-body">' + BIN_SVG +
      '<span class="drag-bin-label">拖到此处删除</span></div>';
    D.body.appendChild(binEl);
    binBody = binEl.querySelector('.drag-bin-body');
    binLabel = binEl.querySelector('.drag-bin-label');
    return binEl;
  }

  /* 当前拖拽的对象类型：只接管磁贴（link）与分类（cat）；
   * 批次（batch）、文件夹内条目（folder-item）、自由排版拖动均不参与删除 */
  function dragTargetKind(){
    var k = gv('dragKind');
    if (k === 'link' && gv('dragId')) return 'link';
    if (k === 'cat' && gv('catDragId')) return 'cat';
    return null;
  }

  function setLid(open){
    open = !!open;
    if (lidOpened === open) return;
    lidOpened = open;
    if (!binEl) return;
    binEl.classList.toggle('lid-open', open);
    binEl.classList.toggle('hot', open);
  }

  function showBin(kind){
    ensureBin();
    if (binShown && binKind === kind) return;
    binKind = kind;
    binShown = true;
    if (binLabel) binLabel.textContent = kind === 'cat' ? '松开删除该分类' : '松开删除该磁贴';
    binEl.classList.add('show');
    binEl.setAttribute('aria-hidden', 'false');
    armWatch();
  }

  function hideBin(){
    setLid(false);
    binKind = null;
    if (!binShown) { if (binEl) { binEl.classList.remove('show', 'hot', 'lid-open'); binEl.setAttribute('aria-hidden', 'true'); } return; }
    binShown = false;
    if (binEl) {
      binEl.classList.remove('show', 'hot', 'lid-open');
      binEl.setAttribute('aria-hidden', 'true');
    }
  }

  /* 兜底：拖拽在极端情况下（如拖拽被浏览器取消而未派发 dragend）没有收尾事件，
   * 这里定时检查拖拽状态，一旦状态被清空就收起垃圾桶，避免幽灵悬浮 */
  function armWatch(){
    if (binWatch) return;
    binWatch = setInterval(function(){
      if (!binShown) { clearInterval(binWatch); binWatch = null; return; }
      if (!dragTargetKind()) { clearInterval(binWatch); binWatch = null; hideBin(); }
    }, 350);
  }

  /* 热区：卡片外接矩形向外扩 14px（放大容错，避免「明明盖住垃圾桶却不生效」） */
  function inHotZone(x, y){
    if (!binShown || !binBody) return false;
    var r = binBody.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    var m = 14;
    return x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m;
  }

  function binCenter(){
    if (!binBody) return { x: window.innerWidth / 2, y: 70 };
    var r = binBody.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  /* 复位既有拖拽状态：必须在调用删除逻辑前清空，
   * 否则 render() 之后 app.js 的 drop / dragend 仍会拿旧 id 走排序，造成顺序被二次改写 */
  function resetDragState(){
    window.dragId = null;
    window.dragKind = null;
    window.catDragId = null;
    try {
      if (NS.collect && typeof NS.collect.dragBatch === 'function') NS.collect.dragBatch(null);
    } catch (e) {}
    try {
      var C = one('#cats');
      if (C) {
        var act = C.querySelectorAll('.dragging-cat, .drop-hover, .drop-bad, .drop-batch, .drop-upgrade, .drop-pos-before, .drop-pos-after');
        for (var i = 0; i < act.length; i++) {
          act[i].classList.remove('dragging-cat', 'drop-hover', 'drop-bad', 'drop-batch', 'drop-upgrade', 'drop-pos-before', 'drop-pos-after');
          act[i].removeAttribute('data-dnd-why');
        }
      }
      var grid = one('#grid');
      if (grid) {
        var ds = grid.querySelectorAll('.dragging');
        for (var j = 0; j < ds.length; j++) ds[j].classList.remove('dragging', 'merge-hover');
      }
    } catch (e) {}
  }

  /* 删除磁贴：复用 tiles.js 的 deleteLink（自带撤销回调与持久化） */
  function dropDeleteLink(id){
    var st = gv('state');
    if (!st || !id) return false;
    var exist = false;
    (st.links || []).forEach(function(l){ if (l && l.id === id) exist = true; });
    if (!exist) return false;
    if (typeof window.deleteLink === 'function') { window.deleteLink(id); return true; }
    st.links = st.links.filter(function(l){ return l && l.id !== id; });
    persist(); reRender(); tip('磁贴已删除');
    return true;
  }

  /* 删除分类：复用 tiles.js 的 deleteCatNow（无二次确认、无 toast），
   * 删除前打一份快照，toast 上提供「撤销」，把分类本身 / 分类归属 / 视图坐标整体还原 */
  function dropDeleteCat(id){
    var st = gv('state');
    if (!st || !id || !st.cats) return false;
    var cat = null;
    st.cats.forEach(function(c){ if (c && c.id === id) cat = c; });
    if (!cat) return false;
    if (typeof window.deleteCatNow !== 'function') { tip('当前环境不支持删除分类'); return false; }

    var snap = {
      cats: JSON.parse(JSON.stringify(st.cats)),
      views: st.views ? JSON.parse(JSON.stringify(st.views)) : null,
      activeCat: gv('activeCat'),
      catOf: {}
    };
    (st.links || []).forEach(function(l){ if (l) snap.catOf[l.id] = l.cat; });
    var name = cat.name || '未命名';

    window.deleteCatNow(id);
    tip('已删除分类「' + name + '」，其下磁贴已移至首个分类', '撤销', function(){
      try { restoreCatSnapshot(snap); } catch (e) {}
    });
    return true;
  }

  function restoreCatSnapshot(snap){
    var st = gv('state');
    if (!st || !snap) return;
    st.cats = snap.cats;
    if (snap.views) st.views = snap.views;
    (st.links || []).forEach(function(l){
      if (!l) return;
      if (snap.catOf[l.id] !== undefined) l.cat = snap.catOf[l.id];
    });
    if (snap.activeCat !== undefined && snap.activeCat !== null) window.activeCat = snap.activeCat;
    persist(); reRender(); tip('已撤销分类删除');
  }

  /* =======================================================================
   * ③ 礼花粒子：纯 DOM + CSS 动画，1.5s 后自动摘除节点
   * ===================================================================== */
  var FX_COLORS = ['#ff5a5f', '#ff9f43', '#ffd93d', '#4dd07a', '#41c7ff', '#7a6bff', '#ff6fd1'];
  var fxHosts = [];
  var FX_TTL = 1500;   /* 与 css/v135.css 的动画时长上限（含延迟）之和严格对齐 */

  function burst(x, y){
    try {
      var host = D.createElement('div');
      host.className = 'fx-burst';
      host.style.left = Math.round(x) + 'px';
      host.style.top = Math.round(y) + 'px';
      var N = 30;
      for (var i = 0; i < N; i++) {
        var p = D.createElement('i');
        p.className = 'fx-p';
        var ang = (Math.PI * 2 * i) / N + (Math.random() - 0.5) * 0.45;
        var dist = 46 + Math.random() * 66;
        var dx = Math.cos(ang) * dist;
        /* 加一点向下偏移，模拟重力下坠，视觉上更像炸开后落下 */
        var dy = Math.sin(ang) * dist + 26 + Math.random() * 18;
        p.style.setProperty('--dx', dx.toFixed(1) + 'px');
        p.style.setProperty('--dy', dy.toFixed(1) + 'px');
        p.style.setProperty('--rz', (Math.random() * 560 - 280).toFixed(0) + 'deg');
        p.style.setProperty('--dur', (700 + Math.random() * 380).toFixed(0) + 'ms');
        p.style.setProperty('--delay', (Math.random() * 90).toFixed(0) + 'ms');
        p.style.background = FX_COLORS[i % FX_COLORS.length];
        if (i % 3 === 0) { p.style.borderRadius = '50%'; }         /* 圆片 / 方块混排 */
        else if (i % 5 === 0) { p.style.width = '4px'; p.style.height = '9px'; }
        host.appendChild(p);
      }
      D.body.appendChild(host);
      fxHosts.push(host);
      setTimeout(function(){
        try { if (host.parentNode) host.parentNode.removeChild(host); } catch (e) {}
        var k = fxHosts.indexOf(host);
        if (k >= 0) fxHosts.splice(k, 1);
      }, FX_TTL);
      return host;
    } catch (e) { return null; }
  }

  /* =======================================================================
   * 事件接线：全部挂在 document 上，不侵入 grid / cats / folderView 的既有监听
   * ===================================================================== */
  function bindDragDelete(){
    /* 1) 拖起：冒泡链走完后再读取状态（app.js / tiles.js 在 grid、cats 的监听里写入 dragId / catDragId） */
    D.addEventListener('dragstart', function(){
      setTimeout(function(){
        var k = dragTargetKind();
        if (k) showBin(k); else hideBin();
      }, 0);
    }, true);

    /* 2) 拖动经过：命中热区就开盖并接管 drop（阻止既有排序逻辑重复处理）
     *    这里顺带承担「重新点亮」职责：指针短暂移出页面（进入浏览器边框）时可能收起了垃圾桶，
     *    只要拖拽状态还在，下一次 dragover 就把它再浮出来，避免拖到一半垃圾桶消失 */
    D.addEventListener('dragover', function(e){
      var k = dragTargetKind();
      if (!k) { if (binShown) hideBin(); return; }
      if (!binShown) showBin(k);
      if (inHotZone(e.clientX, e.clientY)) {
        setLid(true);
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) { try { e.dataTransfer.dropEffect = 'move'; } catch (err) {} }
      } else {
        setLid(false);
      }
    }, true);

    /* 3) 松手：命中热区 → 删除 + 礼花；否则只收盖 */
    D.addEventListener('drop', function(e){
      if (!binShown) return;
      if (!inHotZone(e.clientX, e.clientY)) { hideBin(); return; }
      e.preventDefault();
      e.stopPropagation();
      var kind = dragTargetKind();
      var id = gv('dragId');
      var cid = gv('catDragId');
      var c = binCenter();
      resetDragState();
      hideBin();
      var done = false;
      if (kind === 'link' && id) done = dropDeleteLink(id);
      else if (kind === 'cat' && cid) done = dropDeleteCat(cid);
      if (done) burst(c.x, c.y);
    }, true);

    /* 4) 取消 / 落在别处：合盖并隐藏（指针移出页面导致的收起由上面的 dragover 负责重新点亮） */
    D.addEventListener('dragend', function(){ setTimeout(hideBin, 0); }, true);

    /* 5) 窗口失焦时一并收起，防止常驻悬浮 */
    window.addEventListener('blur', function(){ hideBin(); });
  }

  /* =======================================================================
   * 启动
   * ===================================================================== */
  function boot(){
    try { ensureBin(); } catch (e) {}
    try { bindPresetButton(); } catch (e) {}
    try { bindDragDelete(); } catch (e) {}
  }

  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* ---- 命名空间登记（便于调试与回归测试） ---- */
  NS.v135 = {
    burst: burst,
    showBin: showBin,
    hideBin: hideBin,
    setLid: setLid,
    inHotZone: inHotZone,
    binCenter: binCenter,
    liveFxCount: function(){ return fxHosts.length; }
  };
})();
