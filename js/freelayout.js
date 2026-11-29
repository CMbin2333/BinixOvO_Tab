/* BinixOvO Tab · js/freelayout.js —— 职责：自由排版模式：9×9 网格吸附、Ctrl 拖拽改尺寸、自由拖动定位、
 * 位置永久固定（缩放不改自身位置、放大时只让挡路的邻居纵向让位、不做向上紧凑归位），
 * 「整理本分类布局」为用户主动触发的唯一稠密重排入口（packCategory）
 * 依赖：core.js, storage.js, tiles.js ｜ 暴露：window.Binix.freelayout
 *
 * 与原版 Pro 的对应关系：
 *   - Pro 的 state.freeLayout / state.tileResizeEnabled  ←→ 本页同一对字段（localStorage 持久化）
 *   - Pro 的 gridStepX = tileSize + 28 / gridStepY = tileSize + 26 ←→ 本页 GAP = 18，stepX = stepY = tile + GAP
 *   - Pro 的 Alt + 拖拽缩放 ←→ 本页 Ctrl + 拖拽缩放（本页 Alt 留给系统，Ctrl 更贴合新标签页操作习惯）
 *   - Pro 的 item.width / item.height（网格跨度，1~9）与 freeLayoutWidth / freeLayoutHeight、autoLayoutWidth / autoLayoutHeight 双套尺寸完全保留
 *
 * 【尺寸与模式解耦（本页增强）】
 *   - Ctrl + 拖拽改尺寸在「自由排版」与「等宽自动布局」两种模式下均可用，改完立即 save() 持久化
 *   - 自由排版模式：尺寸 + left/top 绝对定位 + 碰撞下推（Pro 原逻辑）
 *   - 等宽自动布局：尺寸以 grid-column / grid-row 的 span 表达（1~9 步长），磁贴仍由网格流式排布，
 *     `grid-auto-flow: row dense` 负责填空，不出现重叠；开关只控制「磁贴能否任意摆放」，不再是改尺寸的前置条件
 */

var GAP = 18;          /* 与 css/layout.css 中 .grid 的 gap 一致 */
var MAX_SPAN = 9;      /* 9×9 网格上限，与原版 maxSpan = 9 一致 */

/* 交互反馈类重渲染（拖拽落位 / 缩放提交）：走不播放入场动画的通道，避免整页动画打断操作感知 */
function renderQuiet(){
  if (window.Binix && window.Binix.tiles && typeof window.Binix.tiles.renderGridQuiet === 'function') {
    window.Binix.tiles.renderGridQuiet();
  } else if (typeof renderGrid === 'function') {
    renderGrid();
  }
}

/* ================= 视图（页面）维度：坐标与尺寸按视图独立存储 =================
 * 视图 = 'all'（「全部」页）或某个分类页的分类 id。每个视图各自拥有一套完全独立的
 * 磁贴位置与尺寸：同一磁贴在「全部」页被拖动/放大，不影响它在所属分类页的排版，反之亦然。
 *
 * 权威存储：state.views = { <view>: { items: { <linkId>: { ready,w,h,x,y,placed } }, basis:{s,cols} } }
 * 兼容镜像：磁贴自身仍保留 width/height/x/y/freeLayoutPlaced，作为「当前视图」的物化副本，
 *           供旧版导出、Pro 方案互通、以及各渲染/拖拽算法沿用（算法内部仍只读写磁贴对象）。
 * 迁移：旧数据（按磁贴存坐标）在 normalize() 中一次性铺进「全部」页与所属分类页两个视图，
 *       原有布局不丢失，此后两个视图各自独立演进；磁贴被移到新分类时按「全部」页坐标继承。
 */
var ALL_VIEW = 'all';
var loadedView = ALL_VIEW;   /* 磁贴对象当前承载的是哪个页面的数据（模块私有，不参与持久化） */
function numOr(v, d){ var n = Number(v); return isFinite(n) ? n : d; }
/* 当前视图 = 当前选中的分类（'all' 表示「全部」页） */
function currentView(){ return (typeof activeCat === 'string' && activeCat) ? activeCat : ALL_VIEW; }
/* 某视图下实际可见（需要落盘）的磁贴：全部页=所有磁贴，分类页=该分类磁贴 */
function viewLinks(view){
  view = view || currentView();
  if (view === ALL_VIEW) return state.links.slice();
  return state.links.filter(function(l){ return l.cat === view; });
}
function viewsMap(){ if (!state.views || typeof state.views !== 'object') state.views = {}; return state.views; }
function viewRecord(view, create){
  var m = viewsMap(), v = m[view];
  if (!v || typeof v !== 'object') { if (!create) return null; v = m[view] = {}; }
  if (!v.items || typeof v.items !== 'object') v.items = {};
  return v;
}
function itemRecord(view, id, create){
  var v = viewRecord(view, create);
  if (!v || !id) return null;
  var it = v.items[id];
  if (!it || typeof it !== 'object') {
    if (!create) return null;
    it = v.items[id] = {};
  }
  return it;
}
/* 取（必要时创建）某视图下的磁贴记录，并完成该视图的一次性初始化：
 *   - 「全部」页：从磁贴自身的旧字段（旧数据）初始化
 *   - 分类页：优先继承「全部」页的坐标与尺寸，保证首次进入该页时画面不跳变；
 *     磁贴被移动到新分类后，同样按此继承一份独立副本 */
function adoptItem(view, l){
  var it = itemRecord(view, l.id, true);
  if (it.ready === true) {
    it.w = clampSpan(it.w); it.h = clampSpan(it.h);
    it.x = Math.max(0, numOr(it.x, 0)); it.y = Math.max(0, numOr(it.y, 0));
    it.placed = it.placed === true;
    return it;
  }
  var w, h, x, y, placed;
  var all = (view === ALL_VIEW) ? null : itemRecord(ALL_VIEW, l.id, false);
  if (all && all.ready === true) {
    w = all.w; h = all.h; x = all.x; y = all.y; placed = all.placed === true;
  } else {
    w = spanOfFirst([l.width, l.freeLayoutWidth, l.autoLayoutWidth]);
    h = spanOfFirst([l.height, l.freeLayoutHeight, l.autoLayoutHeight]);
    x = numOr(l.x, 0); y = numOr(l.y, 0);
    placed = (l.freeLayoutPlaced === true) || (x > 0 || y > 0);
  }
  it.ready = true;
  it.w = clampSpan(w); it.h = clampSpan(h);
  it.placed = (placed === true);
  it.x = it.placed ? Math.max(0, x) : 0;
  it.y = it.placed ? Math.max(0, y) : 0;
  return it;
}
/* 把某视图的记录物化到磁贴对象（渲染前统一入口；同一时刻磁贴对象上只承载「当前视图」的数据） */
function loadView(view){
  view = view || currentView();
  var rec = viewRecord(view, true);
  viewLinks(view).forEach(function(l){
    var it = adoptItem(view, l);
    var w = clampSpan(it.w), h = clampSpan(it.h);
    l.width = w; l.height = h;
    l.freeLayoutWidth = w; l.freeLayoutHeight = h;
    l.autoLayoutWidth = w; l.autoLayoutHeight = h;
    l.x = Math.max(0, numOr(it.x, 0));
    l.y = Math.max(0, numOr(it.y, 0));
    l.freeLayoutPlaced = (it.placed === true);
  });
  state.freeBasis = (rec.basis && isFinite(rec.basis.s) && isFinite(rec.basis.cols) && rec.basis.s > 0 && rec.basis.cols > 0)
    ? { s: rec.basis.s, cols: rec.basis.cols } : null;
  loadedView = view;   /* 标记磁贴对象当前承载的是哪个页面的数据，供 flush 精准回写 */
  return rec;
}
/* 把磁贴对象上的坐标/尺寸落回该视图记录（保存前统一入口） */
function storeView(view){
  view = view || currentView();
  var rec = viewRecord(view, true);
  viewLinks(view).forEach(function(l){
    var it = itemRecord(view, l.id, true);
    it.ready = true;
    it.w = clampSpan(l.width); it.h = clampSpan(l.height);
    it.x = Math.max(0, numOr(l.x, 0));
    it.y = Math.max(0, numOr(l.y, 0));
    it.placed = (l.freeLayoutPlaced === true);
  });
  if (state.freeBasis && isFinite(state.freeBasis.s) && isFinite(state.freeBasis.cols)) {
    rec.basis = { s: state.freeBasis.s, cols: state.freeBasis.cols };
  } else {
    delete rec.basis;
  }
  return rec;
}
/* 保存前的统一刷盘口（storage.save() 会先调用它，保证任何一处 save() 都不会丢当前视图的布局）。
 * 注意写回「磁贴对象当前承载的那个视图」（loadedView），而不是此刻选中的分类：
 * 分类刚切换、尚未重新渲染时，磁贴对象上仍是上一个页面的数据，写错视图会造成串页。 */
function flush(){ return storeView(loadedView || currentView()); }

/* 视图快照的条目键：普通磁贴用网址；文件夹没有独立网址，
 * 用「folder:首个条目网址|文件夹名」保证跨设备跨 id 都能稳定迁移 */
function viewKeyOfLink(l){
  if (!l) return '';
  if (l.folder === true) {
    var first = (l.items && l.items[0]) || {};
    return 'folder:' + String(first.url || '') + '|' + String(l.title || '');
  }
  return String(l.url || '');
}
/* 两个 view 记录（items 结构）之间的条目记录搬移：合并成文件夹时把落点磁贴的排版继承给文件夹 */
function moveItemRecord(fromRec, toRec, fromId, toId){
  if (!fromRec || !fromRec.items || !toRec || !toRec.items) return false;
  var it = fromRec.items[fromId];
  if (!it) return false;
  toRec.items[toId] = JSON.parse(JSON.stringify(it));
  return true;
}
function moveViewRecords(fromId, toId){
  var m = viewsMap(), n = 0;
  Object.keys(m).forEach(function(v){
    if (moveItemRecord(m[v], m[v], fromId, toId)) {
      delete m[v].items[fromId];
      n++;
    }
  });
  return n;
}
function dropViewRecords(id){
  var m = viewsMap(), n = 0;
  Object.keys(m).forEach(function(v){
    if (m[v] && m[v].items && m[v].items[id]) { delete m[v].items[id]; n++; }
  });
  return n;
}

/* 同网址多磁贴（预设包 / 手动添加均允许重复）时的快照键唯一化：
 * 第 1 块沿用原键（与 Pro 方案、旧快照完全互通），第 N 块追加 #N，
 * 否则两块同网址磁贴会写同一个键、互相覆盖，导出/导入后必然丢一条布局。 */
function uniqueKeyer(){
  var seen = {};
  return function(k){
    if (!k) return '';
    if (!seen[k]) { seen[k] = 1; return k; }
    seen[k] += 1;
    return k + '#' + seen[k];
  };
}
/* 导入端按同样的顺序规则还原键：第 1 块=原键，第 N 块=原键#N */
function keyMatcher(){
  var seq = {};
  return function(base){
    if (!base) return '';
    seq[base] = (seq[base] || 0) + 1;
    return seq[base] === 1 ? base : base + '#' + seq[base];
  };
}
/* 视图快照导出：以「分类名 / all」+ 网址 为键，跨设备、跨 id 迁移都稳定 */
function exportViews(){
  var out = {}, m = viewsMap();
  var nameOf = {}, keyOf = {}, keyer = uniqueKeyer();
  state.cats.forEach(function(c){ nameOf[c.id] = c.name; });
  state.links.forEach(function(l){ keyOf[l.id] = keyer(viewKeyOfLink(l)); });
  Object.keys(m).forEach(function(v){
    var rec = m[v];
    if (!rec || !rec.items) return;
    var key = (v === ALL_VIEW) ? ALL_VIEW : nameOf[v];
    if (!key) return;                       /* 已删除分类的残留视图不导出 */
    var items = {};
    Object.keys(rec.items).forEach(function(id){
      var it = rec.items[id];
      if (!it || it.ready !== true) return;
      var k = keyOf[id];
      if (!k) return;
      var o = { w: clampSpan(it.w), h: clampSpan(it.h) };
      if (it.placed === true) { o.x = Math.max(0, Math.round(numOr(it.x, 0))); o.y = Math.max(0, Math.round(numOr(it.y, 0))); }
      items[k] = o;
    });
    var box = { items: items };
    if (rec.basis && isFinite(rec.basis.s) && isFinite(rec.basis.cols)) box.basis = { s: rec.basis.s, cols: rec.basis.cols };
    out[key] = box;
  });
  return out;
}
/* 视图数据导入：把「分类名 / all」+ 网址 的布局写回为新链接 id 的视图记录（调用方需先重置 state.views） */
function importViews(payload){
  if (!payload || typeof payload !== 'object') return 0;
  var byName = {}, keyToId = {}, matcher = keyMatcher();
  state.cats.forEach(function(c){ byName[c.name] = c.id; });
  state.links.forEach(function(l){ keyToId[matcher(viewKeyOfLink(l))] = l.id; });
  var n = 0;
  Object.keys(payload).forEach(function(key){
    var view = (key === ALL_VIEW) ? ALL_VIEW : byName[key];
    if (!view) return;
    var box = payload[key];
    if (!box || typeof box !== 'object') return;
    var items = (box.items && typeof box.items === 'object') ? box.items : null;
    if (!items) return;
    var rec = viewRecord(view, true);
    Object.keys(items).forEach(function(url){
      var id = keyToId[url], o = items[url];
      if (!id || !o || typeof o !== 'object') return;
      var it = itemRecord(view, id, true);
      it.ready = true;
      it.w = clampSpan(o.w != null ? o.w : o.width);
      it.h = clampSpan(o.h != null ? o.h : o.height);
      it.placed = (o.x != null || o.y != null);
      it.x = Math.max(0, Math.round(numOr(o.x, 0)));
      it.y = Math.max(0, Math.round(numOr(o.y, 0)));
      n++;
    });
    if (box.basis && isFinite(box.basis.s) && isFinite(box.basis.cols)) rec.basis = { s: box.basis.s, cols: box.basis.cols };
  });
  return n;
}

/* ================= 基础几何 ================= */
function step(){
  var t = parseInt(state.tile, 10);
  if (!(t > 0)) t = 92;
  return t + GAP;
}
function clampSpan(v){
  var n = parseInt(v, 10);
  if (!(n > 0)) n = 1;
  return Math.max(1, Math.min(MAX_SPAN, n));
}
/* 多套历史字段取第一个有效跨度（兼容 Pro 的 width / freeLayoutWidth / autoLayoutWidth） */
function spanOfFirst(list){
  for (var i = 0; i < list.length; i++) {
    var n = parseInt(list[i], 10);
    if (isFinite(n) && n > 0) return clampSpan(n);
  }
  return 1;
}
function rectOf(it, s){
  return { item: it, x: it.x || 0, y: it.y || 0, w: clampSpan(it.width) * s, h: clampSpan(it.height) * s };
}
function overlapRect(a, b){
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
function linkById(id){
  for (var i = 0; i < state.links.length; i++) { if (state.links[i].id === id) return state.links[i]; }
  return null;
}

/* ================= 尺寸与坐标规整 ================= */
function normalize(){
  state.links.forEach(function(l){
    /* 尺寸单一来源：width/height；free/auto 三套字段同步写入，保证模式切换与 Pro 方案互通都不丢尺寸 */
    var w = spanOfFirst([l.width, l.freeLayoutWidth, l.autoLayoutWidth]);
    var h = spanOfFirst([l.height, l.freeLayoutHeight, l.autoLayoutHeight]);
    l.width = w; l.height = h;
    l.freeLayoutWidth = w; l.freeLayoutHeight = h;
    l.autoLayoutWidth = w; l.autoLayoutHeight = h;
    if (typeof l.x !== 'number' || !isFinite(l.x)) delete l.x;
    if (typeof l.y !== 'number' || !isFinite(l.y)) delete l.y;
    /* 老数据迁移：非原点坐标视为用户已手动摆放过，保留原位；全 0 坐标属于旧逻辑的默认值，交由 skyline 重排 */
    if (l.freeLayoutPlaced !== true && isFinite(l.x) && isFinite(l.y) && (l.x > 0 || l.y > 0)) l.freeLayoutPlaced = true;
  });
  migrateViews();
}
/* 旧数据（按磁贴存坐标）→ 按视图存坐标（一次性迁移，不丢布局）：
 * 把每个磁贴原有的 x/y/width/height 同时铺进「全部」页与其所属分类页两个视图，
 * 于是迁移完成后两个视图一开始画面一致，但此后各自独立演进、互不影响。
 * 已有视图记录（如方案导入携带的布局）优先保留，不被旧字段覆盖。 */
function migrateViews(){
  if (state.viewScope === 2) { loadView(currentView()); return; }
  viewsMap();
  state.links.forEach(function(l){
    var views = [ALL_VIEW];
    if (l.cat && l.cat !== ALL_VIEW) views.push(l.cat);
    views.forEach(function(v){
      if (itemRecord(v, l.id, false)) return;
      var it = itemRecord(v, l.id, true);
      it.ready = true;
      it.w = clampSpan(l.width); it.h = clampSpan(l.height);
      it.placed = (l.freeLayoutPlaced === true);
      it.x = it.placed ? Math.max(0, numOr(l.x, 0)) : 0;
      it.y = it.placed ? Math.max(0, numOr(l.y, 0)) : 0;
    });
  });
  state.viewScope = 2;
  loadView(currentView());
  try { save(); } catch (e) {}   /* 迁移结果立即落盘，避免下次打开重复迁移 */
}
/* 写回尺寸：三套字段同步，避免模式切换/导出时口径不一致 */
function commitSize(item, w, h){
  if (!item) return;
  item.width = clampSpan(w);
  item.height = clampSpan(h);
  item.autoLayoutWidth = item.width; item.autoLayoutHeight = item.height;
  item.freeLayoutWidth = item.width; item.freeLayoutHeight = item.height;
}

/* ================= 自由态几何：只查询、绝不移动 =================
 * 行为约定（位置固定资产化）：自由排版下磁贴位置完全由用户决定并固定住。
 *   - 缩放只改尺寸，被调整磁贴自身的 left/top 像素级不变
 *   - 放大只受容器右边界与 9 格上限约束；挡路的邻居在松手时沿纵向顺推让位（pushChain）
 *   - 不再把邻居下推 / 上提，也不再做「向上紧凑归位」
 *   - 唯一允许的自动排布入口是用户主动点击「整理本分类布局」（packCategory）
 */
function rectAt(x, y, w, h, s){
  return { x: x || 0, y: y || 0, w: clampSpan(w) * s, h: clampSpan(h) * s };
}
/* 与其它磁贴是否重叠（纯查询） */
function collidesWith(item, allItems, s){
  if (!item) return false;
  s = s || step();
  var r = rectOf(item, s), hit = false;
  (allItems || []).forEach(function(it){
    if (hit || !it || it === item) return;
    if (overlapRect(r, rectOf(it, s))) hit = true;
  });
  return hit;
}
/* left/top 固定、其它磁贴不动的前提下，求不重叠的最大可达跨度。
 * 返回 { w, h, limited }；limited=true 表示请求尺寸被邻居挡住，尺寸增长在障碍处停止。 */
function maxSpanAt(item, wantW, wantH, allItems, s){
  s = s || step();
  var others = [];
  (allItems || []).forEach(function(it){
    if (!it) return;
    if (it === item) return;
    if (item && item.id && it.id === item.id) return;   /* 同一磁贴（含传入的临时快照对象）不算障碍 */
    others.push(rectOf(it, s));
  });
  var wMax = clampSpan(wantW), hMax = clampSpan(wantH);
  for (var w = wMax; w >= 1; w--) {
    for (var h = hMax; h >= 1; h--) {
      var r = rectAt(item.x, item.y, w, h, s), bad = false;
      for (var i = 0; i < others.length; i++) {
        if (overlapRect(r, others[i])) { bad = true; break; }
      }
      if (!bad) return { w: w, h: h, limited: (w < wMax || h < hMax) };
    }
  }
  return { w: 1, h: 1, limited: true };
}
/* 放大让位：被操作磁贴（pinned）的位置与尺寸一律不动，其它与之重叠的磁贴
 * 沿纵向顺推到障碍正下方，并持续迭代直到全图无重叠（或被围死无法再让）。
 * pinned 传 null 表示没有固定对象，按「谁在上面谁不动」的顺序消重（用于尺寸/列数变化后的自动修复）。
 * 只推挡路的，不做全局重排、不做向上紧凑。返回被移动的磁贴数量。 */
function pushChain(pinned, allItems, s){
  s = s || step();
  var list = (allItems || []).filter(function(it){ return it && it.freeLayoutPlaced === true; });
  if (list.length < 2) return 0;
  var movedSet = {}, guard = 0, changed = true;
  while (changed && guard++ < 80) {
    changed = false;
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      for (var j = i + 1; j < list.length; j++) {
        var b = list[j];
        if (!overlapRect(rectOf(a, s), rectOf(b, s))) continue;
        var mover, anchor;
        if (pinned && a.id === pinned.id) { mover = b; anchor = a; }
        else if (pinned && b.id === pinned.id) { mover = a; anchor = b; }
        else if ((a.y || 0) >= (b.y || 0)) { mover = a; anchor = b; }
        else { mover = b; anchor = a; }
        var ra = rectOf(anchor, s);
        var ny = ra.y + ra.h;                       /* 顺推到障碍正下方，横向位置保持不动 */
        if (mover.y === ny) {                       /* 已经贴住障碍仍然重叠：再让一格，避免死循环 */
          ny = (mover.y || 0) + s;
        }
        if (ny === mover.y) continue;
        mover.y = ny;
        movedSet[mover.id] = 1;
        changed = true;
      }
    }
  }
  return Object.keys(movedSet).length;
}

/* 兼容旧接口：自由态不再做全局推挤/紧凑，保留空实现避免外部调用报错 */
function resolveFreeLayoutCollisions(){ return false; }
/* 兼容旧接口：改尺寸只写回尺寸字段，不移动任何磁贴（推挤逻辑已废弃） */
function detectAndPushTiles(currentItem, newWidth, newHeight, allItems){
  if (!currentItem) return allItems;
  commitSize(currentItem, newWidth, newHeight);
  return allItems;
}

/* ================= 渲染：把几何写到 DOM ================= */
function gridCols(grid){
  var w = grid.clientWidth || grid.offsetWidth || 960;
  var s = step();
  return Math.max(1, Math.floor((w + GAP) / s));
}
/* 等宽自动布局下把跨度写到 DOM：grid-column / grid-row 的 span（1~9），磁贴仍由网格流式排布 */
function setSpans(tile, w, h){
  w = clampSpan(w); h = clampSpan(h);
  tile.style.gridColumnEnd = w > 1 ? 'span ' + w : '';
  tile.style.gridRowEnd = h > 1 ? 'span ' + h : '';
  /* 尺寸完全交给网格轨道（tile + gap），不写死 px，磁贴尺寸设置变化时同步生效 */
  tile.style.width = ''; tile.style.height = '';
  tile.dataset.itemW = w; tile.dataset.itemH = h;
  tile.style.setProperty('--sw', w);
  tile.style.setProperty('--sh', h);
  tile.classList.toggle('tile-resized', w > 1 || h > 1);
}
/* 布局写入期临时关掉磁贴的 left/top/width/height 过渡（.grid.free-mode .tile 上的 260ms 过渡）。
   根因：renderGrid 重建 DOM 后，磁贴的 CSS 起始位是 left/top:0，本函数随后写入的目标坐标会被这段
   过渡「演」过去；在过渡结束前量矩形，全页磁贴都还是 (0,0) 那一点（尺寸则是 0→目标的中途值），
   于是任何「渲染后立刻量几何」的调用方（复制磁贴的重叠检测、拖拽起点的矩形快照）都读到假数据，
   肉眼则是每次渲染整页磁贴从左上角弹射一遍。写入期挂类、写完两帧再摘，过渡与交互动画均不受影响。 */
function lockLayoutTransition(grid){
  if (!grid) return;
  grid.classList.add('lay-no-trans');
  var clear = function(){ grid.classList.remove('lay-no-trans'); };
  if (grid.__layTransRaf) { cancelAnimationFrame(grid.__layTransRaf); grid.__layTransRaf = 0; }
  if (window.requestAnimationFrame) {
    /* 双帧：确保「过渡关闭」这一帧的样式已被采用，摘掉类时目标值已是当前值，不会补播动画 */
    grid.__layTransRaf = requestAnimationFrame(function(){
      grid.__layTransRaf = requestAnimationFrame(function(){ grid.__layTransRaf = 0; clear(); });
    });
  } else {
    clear();
  }
}

/* 在「当前视图」坐标系里，为 item 找离 (tx,ty) 最近的一个能完整放下自身的空位。
   规则与 placeCopyNear 一致：以目标格为中心按切比雪夫半径逐环外扫，右侧优先、其次下方。
   用于拖拽落点被占用时把磁贴贴到最近的空位（绝不推挤邻居，也不静默还原成没动过）。 */
function nearestFreeSlot(item, tx, ty, links, s, avoidX, avoidY){
  if (!item) return null;
  var grid = document.getElementById('grid');
  var cols = grid ? gridCols(grid) : 12;
  var occ = {}, maxRow = 0;
  var mark = function(c0, r0, w, h){
    for (var c = c0; c < c0 + w; c++) for (var q = r0; q < r0 + h; q++) occ[q + ':' + c] = 1;
    if (r0 + h - 1 > maxRow) maxRow = r0 + h - 1;
  };
  var free = function(c0, r0, w, h){
    if (c0 < 0 || r0 < 0 || c0 + w > cols) return false;
    for (var c = c0; c < c0 + w; c++) for (var q = r0; q < r0 + h; q++) if (occ[q + ':' + c]) return false;
    return true;
  };
  (links || []).forEach(function(l){
    if (!l || l.id === item.id || l.freeLayoutPlaced !== true) return;
    mark(Math.round(Math.max(0, numOr(l.x, 0)) / s), Math.round(Math.max(0, numOr(l.y, 0)) / s),
         Math.min(clampSpan(l.width), cols), clampSpan(l.height));
  });
  var w = Math.min(clampSpan(item.width), cols), h = clampSpan(item.height);
  var baseC = Math.round(numOr(tx, 0) / s), baseR = Math.round(numOr(ty, 0) / s);
  var maxR = Math.max(cols, maxRow + h) + 3;
  for (var r = 1; r <= maxR; r++) {
    var ring = [];
    for (var dc = -r; dc <= r; dc++) {
      for (var dr = -r; dr <= r; dr++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== r) continue;
        ring.push({ dc: dc, dr: dr, cost: Math.abs(dr) * 1.0 + Math.abs(dc) * 0.35 + (dr > 0 ? 0.05 : 0) });
      }
    }
    ring.sort(function(a, b){ return a.cost - b.cost; });
    for (var i = 0; i < ring.length; i++) {
      var c0 = baseC + ring[i].dc, r0 = baseR + ring[i].dr;
      /* 排除磁贴自身当前所在格：否则「离落点最近的空位」永远先命中自己原来那格，
         拖拽结果就退化成「拖了但坐标没变」（自身格已从占用表里剔除，会被判为空位）。 */
      if (avoidX != null && c0 * s === avoidX && r0 * s === avoidY) continue;
      if (free(c0, r0, w, h)) return { x: c0 * s, y: r0 * s, col: c0, row: r0 };
    }
  }
  for (var row = 0; row <= maxRow + h; row++) {
    for (var col = 0; col + w <= cols; col++) {
      if (avoidX != null && col * s === avoidX && row * s === avoidY) continue;
      if (free(col, row, w, h)) return { x: col * s, y: row * s, col: col, row: row };
    }
  }
  return null;
}

function applyToGrid(grid, arr){
  if (!grid) return;
  var tiles = $$('.tile', grid);
  var free = !!state.freeLayout;
  grid.classList.toggle('free-mode', free);
  document.body.classList.toggle('free-layout-mode', free);
  lockLayoutTransition(grid);

  if (!tiles.length) { grid.style.height = ''; return; }

  /* 视图维度入口：渲染前先把「当前页」这套坐标/尺寸/坐标基准载入磁贴对象。
     「全部」页与每一个分类页各有一套完全独立的记录，互不覆盖。 */
  loadView(currentView());

  var s = step();

  /* ---- 自动布局：等宽网格；多格磁贴用 grid span + 显式宽高保持一致尺寸 ---- */
  if (!free) {
    grid.style.height = '';
    grid.style.gridAutoFlow = 'row dense';   /* 跨度磁贴留下的空档由后续磁贴填充，避免大片空洞 */
    tiles.forEach(function(tile){
      var it = linkById(tile.getAttribute('data-id'));
      var w = clampSpan(it ? it.width : 1), h = clampSpan(it ? it.height : 1);
      tile.style.left = ''; tile.style.top = '';
      tile.dataset.x = ''; tile.dataset.y = '';
      setSpans(tile, w, h);
    });
    return;
  }

  /* ---- 自由布局：绝对定位，坐标吸附 9×9 网格 ---- */
  grid.style.gridAutoFlow = '';
  var cols = gridCols(grid);

  /* 0) 坐标基准：像素坐标只跟「磁贴步长」绑定，绝不跟窗口列数绑定。
        旧实现按 cols 比例做横向重映射、再 pushChain 推挤，窗口每变一次就把整页坐标压一次；
        推挤/压缩的结果又被 save() 写盘固化，于是每换一档窗口宽度就多出一批空洞，且不可逆
        —— 这正是「磁贴之间莫名其妙空一大片」的根因。
        现在：列数变化只更新基准记录，一个像素都不动；只有磁贴尺寸（step）变化时才按步长等比重映射，
        等比缩放不改变相对间距，因此既不新增重叠，也不新增空洞。 */
  var basis = state.freeBasis;
  if (!basis || !isFinite(basis.s) || !isFinite(basis.cols) || basis.s <= 0 || basis.cols <= 0) {
    state.freeBasis = { s: s, cols: cols };
  } else if (basis.s !== s) {
    var ratio = s / basis.s;
    arr.forEach(function(it){
      if (it.freeLayoutPlaced !== true) return;
      var c = (isFinite(it.x) ? it.x : 0) / basis.s;
      var r = (isFinite(it.y) ? it.y : 0) / basis.s;
      it.x = Math.max(0, Math.round(c * ratio)) * s;
      it.y = Math.max(0, Math.round(r * ratio)) * s;
    });
    state.freeBasis = { s: s, cols: cols };
    save();
  } else if (basis.cols !== cols) {
    state.freeBasis = { s: s, cols: cols };   /* 列数变了只更新基准记录，不动任何坐标 */
  }

  /* 1) 已落位磁贴（用户拖动过 / 方案导入自带坐标）保留原像素坐标：不做吸附、不参与重排，
        也不随窗口宽度（列数）变化重新排布 —— 位置完全由用户决定并固定 */
  arr.forEach(function(it){
    if (it.freeLayoutPlaced === true) {
      if (!isFinite(it.x)) it.x = 0;
      if (!isFinite(it.y)) it.y = 0;
      if (it.x < 0) it.x = 0;
      if (it.y < 0) it.y = 0;
    }
  });

  /* 2) 首次进入自由态、尚无有效坐标的磁贴：按自动布局的视觉顺序（DOM 顺序）做稠密首适配填充。
        规则与 CSS grid-auto-flow: row dense 一致：从左上开始逐行扫描，按磁贴自身实际 w×h 占位
        找到第一个能完整放下的空位，保证互不重叠、顺序与自动布局一致、不留多余空洞。 */
  var occMap = {}, occMaxRow = 0;
  var markCells = function(c0, r0, w, h){
    for (var c = c0; c < c0 + w; c++) for (var q = r0; q < r0 + h; q++) occMap[q + ':' + c] = 1;
    if (r0 + h - 1 > occMaxRow) occMaxRow = r0 + h - 1;
  };
  var cellsFree = function(c0, r0, w, h){
    for (var c = c0; c < c0 + w; c++) for (var q = r0; q < r0 + h; q++) if (occMap[q + ':' + c]) return false;
    return true;
  };
  var packedCount = 0;
  arr.forEach(function(it){
    var w = Math.min(clampSpan(it.width), cols), h = clampSpan(it.height);
    if (it.freeLayoutPlaced === true) {
      markCells(Math.round(it.x / s), Math.round(it.y / s), w, h);
      return;
    }
    var slot = null, row, col;
    for (row = 0; !slot && row <= occMaxRow + h; row++) {
      for (col = 0; col + w <= cols; col++) {
        if (cellsFree(col, row, w, h)) { slot = { col: col, row: row }; break; }
      }
    }
    if (!slot) slot = { col: 0, row: occMaxRow + 1 };
    it.x = slot.col * s;
    it.y = slot.row * s;
    it.freeLayoutPlaced = true;
    packedCount++;
    markCells(slot.col, slot.row, w, h);
  });

  /* 初始化结果写回数据并持久化：反复开关自由排版、刷新页面都不再重算，布局稳定 */
  state.freeBasis = { s: s, cols: cols };   /* 记录本次排布所用的磁贴步长与列数基准 */
  if (packedCount) save();

  /* 3) 不做任何兜底推移：数据坐标即最终渲染坐标（可能存在的重叠只统计、不修正，
        绝不因为渲染而移动用户已摆放的磁贴；需要消除重叠请用户主动点「整理本分类布局」） */
  var placed = [], posMap = {}, overlapCount = 0;
  var gridW = grid.clientWidth || 0;
  arr.forEach(function(it){
    var w = clampSpan(it.width), h = clampSpan(it.height);
    var x = it.x || 0, y = it.y || 0;
    /* 显示保护：窗口变窄时只按「当前列余量」收窄渲染宽度，绝不左移坐标
       （左移会压到左邻磁贴，制造视觉重叠与错位，看起来就是一块块错位的空洞）。
       数据坐标一个字节都不改，窗口变回原宽即原样恢复。 */
    if (gridW > 0 && (w * s - GAP) > gridW) {
      var fit = Math.floor((gridW - x + GAP) / s);
      w = Math.max(1, Math.min(w, fit));
    }
    var r = { x: x, y: y, w: w * s, h: h * s };
    placed.forEach(function(p){ if (overlapRect(r, p)) overlapCount++; });
    placed.push(r);
    posMap[it.id] = { x: r.x, y: r.y, w: w, h: h };
  });
  grid.dataset.overlap = String(overlapCount);

  var maxBottom = 0;
  tiles.forEach(function(tile){
    var p = posMap[tile.getAttribute('data-id')];
    if (!p) return;
    tile.style.left = p.x + 'px';
    tile.style.top = p.y + 'px';
    tile.style.gridColumnEnd = ''; tile.style.gridRowEnd = '';
    tile.style.width = (p.w * s - GAP) + 'px';
    tile.style.height = (p.h * s - GAP) + 'px';
    tile.dataset.itemW = p.w; tile.dataset.itemH = p.h;
    tile.dataset.x = p.x; tile.dataset.y = p.y;
    tile.style.setProperty('--sw', p.w);
    tile.style.setProperty('--sh', p.h);
    tile.classList.toggle('tile-resized', p.w > 1 || p.h > 1);
    maxBottom = Math.max(maxBottom, p.y + p.h * s);
  });
  grid.style.height = (maxBottom ? maxBottom - GAP : 0) + 'px';
}

/* ================= 用户主动重排：整理本分类布局（唯一允许自动排布的入口） =================
 * 自由态不再有任何自动位移；只有用户主动点击该入口（并确认）才做一次稠密重排，
 * 重排规则与首次入场一致：按视觉顺序、按实际 w×h 占位找第一个完整空位（等价 row dense）。
 */
function packPositions(arr, cols){
  var s = step();
  var occMap = {}, occMaxRow = 0, out = {};
  function mark(c0, r0, w, h){
    for (var c = c0; c < c0 + w; c++) for (var q = r0; q < r0 + h; q++) occMap[q + ':' + c] = 1;
    if (r0 + h - 1 > occMaxRow) occMaxRow = r0 + h - 1;
  }
  function free(c0, r0, w, h){
    for (var c = c0; c < c0 + w; c++) for (var q = r0; q < r0 + h; q++) if (occMap[q + ':' + c]) return false;
    return true;
  }
  arr.forEach(function(it){
    var w = Math.min(clampSpan(it.width), cols), h = clampSpan(it.height);
    var slot = null, row, col;
    for (row = 0; !slot && row <= occMaxRow + h; row++) {
      for (col = 0; col + w <= cols; col++) {
        if (free(col, row, w, h)) { slot = { col: col, row: row }; break; }
      }
    }
    if (!slot) slot = { col: 0, row: occMaxRow + 1 };
    out[it.id] = { x: slot.col * s, y: slot.row * s };
    mark(slot.col, slot.row, w, h);
  });
  return out;
}
function packCategory(){
  if (!state.freeLayout) { toast('请先开启自由排版模式，再整理本分类布局'); return false; }
  loadView(currentView());   /* 只整理「当前页面」这一套坐标 */
  var arr = visibleLinks();
  if (!arr.length) { toast('当前分类没有磁贴'); return false; }
  var pageName = (currentView() === ALL_VIEW) ? '「全部」页' : '本分类页';
  var run = function(){
    var grid = $('#grid');
    var cols = grid ? gridCols(grid) : 4;
    var pos = packPositions(arr, cols);
    arr.forEach(function(it){
      var p = pos[it.id];
      if (!p) return;
      it.x = p.x; it.y = p.y;
      it.freeLayoutPlaced = true;
      delete it.freeMaxSpanW; delete it.freeMaxSpanH;
    });
    state.freeBasis = { s: step(), cols: cols };   /* 重排后同步坐标基准，避免下次渲染被再次换算 */
    save();   /* 重排结果立即写盘持久化（写入当前页面的视图记录），刷新后保持 */
    renderGrid();
    toast('已整理' + pageName + '布局：' + arr.length + ' 个磁贴已稠密重排并保存');
  };
  var msg = '将把' + pageName + '的 ' + arr.length + ' 个磁贴按视觉顺序稠密重排，消除空隙与重叠。\n'
          + '这会改变你手动摆放的位置；重排只执行这一次，之后磁贴位置仍完全由你掌控。\n'
          + '其他页面（「全部」页与其它分类页）的排版不受影响。';
  if (window.Binix && window.Binix.tiles && typeof window.Binix.tiles.confirmBox === 'function') {
    window.Binix.tiles.confirmBox('整理本分类布局', msg, run, '整理');
  } else if (window.confirm) {
    if (window.confirm(msg)) run();
  } else {
    run();
  }
  return true;
}

/* 拖动/缩放过程中按 dataset 实时校正容器高度，避免溢出或塌陷 */
function syncGridHeight(grid){
  var maxBottom = 0;
  var s = step();
  $$('.tile', grid).forEach(function(tile){
    var y = parseFloat(tile.style.top) || 0;
    /* 高度改用「行跨度 × 步长 − 间距」直接算：自由态磁贴的高就是按这个公式写进 style 的。
     * 旧实现逐块读 offsetHeight，属于强制同步布局 —— 缩放 / 拖动期间每帧一次，
     * 磁贴越多越卡。这里全部改为纯算术，循环内 0 次布局查询。 */
    var hRow = parseFloat(tile.dataset.itemH);
    var h = (isFinite(hRow) && hRow > 0) ? (hRow * s - GAP) : (tile.offsetHeight || 0);
    maxBottom = Math.max(maxBottom, y + h);
  });
  grid.style.height = (maxBottom ? maxBottom + GAP : 0) + 'px';
}

/* ================= 交互：Ctrl + 拖拽改尺寸 / 直接拖拽改位置 ================= */
function blockNextClick(tile){
  var stop = function(ce){ ce.preventDefault(); ce.stopPropagation(); tile.removeEventListener('click', stop, true); };
  tile.addEventListener('click', stop, true);
  setTimeout(function(){ tile.removeEventListener('click', stop, true); }, 320);
}

function startResize(e, tile, item){
  e.preventDefault(); e.stopPropagation();
  var s = step();
  var free = !!state.freeLayout;
  var startX = e.clientX, startY = e.clientY;
  var baseW = tile.offsetWidth, baseH = tile.offsetHeight;
  var lastW = clampSpan(item.width), lastH = clampSpan(item.height);
  /* 位置锁定：缩放全程不改动 left/top，也不允许其它磁贴移动 */
  var initX = isFinite(item.x) ? item.x : (parseFloat(tile.style.left) || 0);
  var initY = isFinite(item.y) ? item.y : (parseFloat(tile.style.top) || 0);
  var moved = false, blocked = false, reachW = lastW, reachH = lastH;

  tile.classList.add('is-resizing');
  document.body.classList.add('free-busy');
  closeMenu();

  /* 按帧节流：mousemove 只登记最新坐标，所有样式写入统一放进 requestAnimationFrame，
   * 一帧最多一次（与自由拖动同一套策略）。旧实现每个 mousemove 都写 4~6 个样式属性并触发
   * 一次 syncGridHeight，高速拖动时每秒数十次写入会连续触发同步布局，表现为缩放发涩、掉帧。 */
  var pendingEv = null, rafId = 0;
  function onMove(ev){
    pendingEv = ev;
    if (rafId) return;
    rafId = requestAnimationFrame(function(){ rafId = 0; paint(pendingEv); });
  }
  function paint(ev){
    if (!ev) return;
    var dw = ev.clientX - startX, dh = ev.clientY - startY;
    if (!moved && Math.abs(dw) < 2 && Math.abs(dh) < 2) return;
    moved = true;
    var nw = clampSpan(Math.round((baseW + dw + GAP) / s));
    var nh = clampSpan(Math.round((baseH + dh + GAP) / s));
    if (free) {
      /* 自由排版：left/top 像素级不变，只改尺寸。放大上限 = 容器右边界 + 四周真实空位，
         撞到邻居就停在自己的格子里，其它磁贴一动不动（不再 pushChain 把邻居顺推让位，
         否则每次放大都会把邻居顶到别处、留下一条谁也用不上的空洞）。 */
      blocked = false;
      var colsNow = gridCols(tile.parentNode);
      var colStart = Math.max(0, Math.round(initX / s));
      var maxW = Math.max(1, colsNow - colStart);
      if (nw > maxW) { nw = maxW; blocked = true; reachW = maxW; }
      var room = maxSpanAt({ id: item.id, x: initX, y: initY }, nw, nh, visibleLinks(), s);
      if (nw > room.w) { nw = room.w; blocked = true; reachW = room.w; }
      if (nh > room.h) { nh = room.h; blocked = true; reachH = room.h; }
    }
    if (nw === lastW && nh === lastH) return;
    lastW = nw; lastH = nh;
    if (free) {
      /* 只改宽高，绝不触碰自身 left/top；松手时才让挡路的邻居纵向让位 */
      tile.style.width = (nw * s - GAP) + 'px';
      tile.style.height = (nh * s - GAP) + 'px';
      tile.dataset.itemW = nw; tile.dataset.itemH = nh;
      tile.style.setProperty('--sw', nw);
      tile.style.setProperty('--sh', nh);
      tile.classList.toggle('tile-resized', nw > 1 || nh > 1);
      syncGridHeight(tile.parentNode);
    } else {
      /* 等宽自动布局：以网格跨度实时预览，磁贴仍由网格流式排布，不转绝对定位 */
      setSpans(tile, nw, nh);
    }
  }
  function onUp(){
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('mouseup', onUp, true);
    /* 收尾：把还没执行的那一帧预览同步补上，保证 lastW/lastH 是松手瞬间的最新值 */
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; paint(pendingEv); }
    tile.classList.remove('is-resizing');
    document.body.classList.remove('free-busy');
    if (!moved) return;
    if (free) {
      /* 位置固定资产化：left/top 写回缩放前的像素值；只有被挡住放大路径的邻居会纵向让位 */
      item.x = initX; item.y = initY;
      item.freeLayoutPlaced = true;
      delete item.freeMaxSpanW; delete item.freeMaxSpanH;
    }
    commitSize(item, lastW, lastH);
    save();
    renderQuiet();   /* 缩放提交属交互反馈：重建 DOM 但不重播整页入场动画 */
    blockNextClick(tile);
    if (!free) {
      toast('磁贴已调整为 ' + lastW + '×' + lastH + '（等宽网格跨度）');
    } else if (blocked) {
      toast('磁贴已调整为 ' + lastW + '×' + lastH + '：受相邻磁贴/边界限制，最大只能到 ' + reachW + '×' + reachH);
    } else {
      toast('磁贴已放大为 ' + lastW + '×' + lastH + '：位置保持不变');
    }
  }
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('mouseup', onUp, true);
}

function startMove(e, tile, item){
  if (e.target.closest && e.target.closest('.tile-more')) return;   /* 右上角菜单按钮保持原行为 */
  e.preventDefault(); e.stopPropagation();
  var s = step();
  var grid = tile.parentNode;
  var startX = e.clientX, startY = e.clientY;
  var initX = parseFloat(tile.style.left) || 0;
  var initY = parseFloat(tile.style.top) || 0;
  var maxX = Math.max(0, (grid.clientWidth || 0) - tile.offsetWidth);
  var dragged = false, lastDx = 0, lastDy = 0;
  var dropCat = null, dropTile = null;   /* 自由排版拖拽时的落点：侧栏分类 / 可合并磁贴 */

  /* ---------- 性能约束（文件夹磁贴拖动卡顿的修复点） ----------
     ① 位移只写 transform:translate3d：走合成层，不触发容器与邻居的布局/重绘；
     ② mousemove 只登记坐标，写样式统一放进 requestAnimationFrame，一帧最多一次（按帧节流）；
     ③ 落点命中不再每帧 querySelectorAll + N 次 getBoundingClientRect + offsetHeight（强制同步布局），
        改为拖动开始时抓一次矩形快照整场复用 —— 拖动期间其它磁贴不会移动，快照始终有效；
        自身矩形用「起始矩形 + 累计位移」算，全程 0 次 DOM 查询；
     ④ 落点高亮只在目标变化时刷新一次，避免每帧增删 class 触发整页样式重算；
     ⑤ 容器高度只在真的需要变高时写一次，不再每帧读 offsetHeight 反向强制布局。 */
  var tileH = tile.offsetHeight;
  var gridH = grid.offsetHeight || 0;
  var T = (window.Binix && window.Binix.tiles) ? window.Binix.tiles : null;
  var snap = null, self0 = null;
  var rafId = 0, pendingX = 0, pendingY = 0;
  var hintCat = null, hintTile = null;

  closeMenu();

  function paint(){
    rafId = 0;
    if (!dragged) return;
    var nx = Math.max(0, Math.min(maxX, initX + lastDx));
    var ny = Math.max(0, initY + lastDy);
    var dx = nx - initX, dy = ny - initY;
    tile.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0)';
    if (ny + tileH + GAP > gridH) {
      gridH = Math.round(ny + tileH + GAP);
      grid.style.height = gridH + 'px';
    }
    if (!T || !T.dropProbe) return;
    var cache = null;
    if (snap && self0) {
      cache = {
        self: {
          left: self0.left + dx, top: self0.top + dy,
          right: self0.right + dx, bottom: self0.bottom + dy,
          width: self0.width, height: self0.height
        },
        list: snap
      };
    }
    var probe = T.dropProbe(pendingX, pendingY, item.id, cache);
    if (!probe) return;
    if (probe.cat !== hintCat || probe.tile !== hintTile) {
      hintCat = probe.cat; hintTile = probe.tile;
      dropCat = probe.cat; dropTile = probe.tile;
      if (T.applyDropHints) T.applyDropHints(probe);
    }
  }
  function endDragClass(){
    tile.classList.remove('is-free-dragging');
    document.body.classList.remove('free-busy');
  }
  function onMove(ev){
    lastDx = ev.clientX - startX; lastDy = ev.clientY - startY;
    if (!dragged) {
      if (Math.abs(lastDx) < 4 && Math.abs(lastDy) < 4) return;
      dragged = true;
      tile.classList.add('is-free-dragging');
      document.body.classList.add('free-busy');
      self0 = tile.getBoundingClientRect();
      snap = (T && T.snapshotTileRects) ? T.snapshotTileRects(item.id) : null;
    }
    pendingX = ev.clientX; pendingY = ev.clientY;
    if (!rafId) rafId = (window.requestAnimationFrame ? requestAnimationFrame(paint) : (paint(), 0));
  }
  function onUp(){
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('mouseup', onUp, true);
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; if (dragged) paint(); }
    if (!dragged) { endDragClass(); return; }   /* 只是普通点击，交给链接默认跳转 */
    if (T && T.clearDropHints) T.clearDropHints();
    /* ① 松手在侧栏分类上：移入该分类（位置不再变更） */
    if (dropCat && T && T.moveLinkToCat) {
      tile.style.transform = '';
      endDragClass();
      blockNextClick(tile);
      T.moveLinkToCat(item.id, dropCat);
      return;
    }
    /* ② 松手在另一块磁贴身上：合并为文件夹 */
    if (dropTile && T && T.mergeTiles) {
      tile.style.transform = '';
      endDragClass();
      blockNextClick(tile);
      T.mergeTiles(item.id, dropTile);
      return;
    }
    var nx = Math.max(0, Math.round((initX + lastDx) / s) * s);
    var ny = Math.max(0, Math.round((initY + lastDy) / s) * s);
    /* 先把最终像素写进 left/top、清掉 transform（此时 transition:none 仍生效，不会二次动画），
       再摘掉拖动类，落位干净利落 */
    tile.style.transform = '';
    tile.style.left = nx + 'px';
    tile.style.top = ny + 'px';
    tile.dataset.x = nx; tile.dataset.y = ny;
    item.x = nx; item.y = ny;
    /* 落点被占用时不做推挤（绝不移动邻居）：把磁贴贴到离落点最近的完整空位。
       旧实现一律还原到拖动前的位置，等价于「用户拖了但坐标一点没变」——分类页里拖动磁贴
       只要落点压到任一邻居就判为无效操作，视图坐标因此永远与「全部」页相同。
       只有整页都放不下（找不到任何空位）时才退回原位。 */
    if (collidesWith(item, visibleLinks(), s)) {
      var spot = nearestFreeSlot(item, nx, ny, visibleLinks(), s, initX, initY);
      if (spot) {
        item.x = spot.x; item.y = spot.y;
        item.freeLayoutPlaced = true;
        endDragClass();
        save();
        renderQuiet();
        blockNextClick(tile);
        toast('落点已被其它磁贴占用，磁贴已贴到最近的空位（不会挤动其它磁贴）');
        return;
      }
      item.x = initX; item.y = initY;
      item.freeLayoutPlaced = true;
      endDragClass();
      save();
      renderQuiet();
      blockNextClick(tile);
      toast('该位置已被其它磁贴占用，磁贴已还原到原位（不会挤动其它磁贴）');
      return;
    }
    item.freeLayoutPlaced = true;   /* 用户手动落位：此后进入自由态一律保留该坐标 */
    endDragClass();
    save();
    renderQuiet();   /* 拖拽落位属交互反馈：不重播整页入场动画 */
    blockNextClick(tile);
  }
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('mouseup', onUp, true);
}

function onGridMouseDown(e){
  if (e.button !== 0) return;
  /* 多选模式：自由排版拖拽与 Ctrl 缩放全部禁用，mousedown 直接放行给点击勾选逻辑 */
  if (window.Binix && window.Binix.batch && window.Binix.batch.isActive()) return;
  var tile = e.target.closest ? e.target.closest('.tile') : null;
  if (!tile) return;
  var item = linkById(tile.getAttribute('data-id'));
  if (!item) return;
  /* 磁贴内部交互元素（输入 / 按钮 / 可滚动区）：不接管，避免抢走文字选择与点击。
     注意：磁贴本体就是 <a class='tile'>，排除选择器里不能含 a，否则 closest('a') 命中磁贴自身，
     tile.contains(act) 恒真 → 自由排版拖动与 Ctrl 缩放全部被阻断（拖动功能丢失的根因）。 */
  var act = e.target.closest ? e.target.closest("input,textarea,select,button,[contenteditable='true']") : null;
  if (act && act !== tile && tile.contains(act)) return;
  /* Ctrl / Cmd + 拖拽改尺寸：与自由排版模式解耦，任意模式下均可用 */
  if (e.ctrlKey || e.metaKey) {
    startResize(e, tile, item);
    return;
  }
  /* 等宽自动布局：不拦截，交回原生 HTML5 拖拽排序 */
  if (!state.freeLayout) return;
  startMove(e, tile, item);
}

function bindGrid(grid){
  if (!grid || grid.__freeBound) return;
  grid.__freeBound = true;
  /* 捕获阶段抢先处理，避免 <a> 的原生拖动与默认点击跟随 */
  grid.addEventListener('mousedown', onGridMouseDown, true);
  document.addEventListener('keydown', function(e){
    if (e.key === 'Control' || e.key === 'Meta') document.body.classList.add('ctrl-key-held');
  }, true);
  document.addEventListener('keyup', function(e){
    if (e.key === 'Control' || e.key === 'Meta') document.body.classList.remove('ctrl-key-held');
  }, true);
  window.addEventListener('blur', function(){ document.body.classList.remove('ctrl-key-held'); });
}

/* ================= 自由排版模式开关（只控制摆放，不影响尺寸能力） ================= */
function toggleFreeLayout(on){
  var next = (typeof on === 'boolean') ? on : !state.freeLayout;
  if (next === state.freeLayout) { renderGrid(); return; }
  state.freeLayout = next;
  /* 切换前先确认磁贴对象承载的是「当前页面」这一套数据，再统一尺寸字段，
     避免把 A 页的坐标/尺寸顺手写进 B 页的视图记录 */
  loadView(currentView());
  /* 尺寸与模式解耦：切换只改「能否任意摆放」，已调整的宽高在两种模式下都保留 */
  state.links.forEach(function(l){ commitSize(l, l.width, l.height); });
  save();
  renderGrid();
  if (window.Binix && window.Binix.ui && window.Binix.ui.renderSettings) window.Binix.ui.renderSettings();
  toast(next ? '自由排版模式已开启：磁贴可任意摆放（Ctrl+拖拽调整尺寸在两种模式下均可用）'
             : '已关闭自由排版模式：磁贴回到等宽自动排布，已调整的尺寸保留');
}

/* ================= 复制磁贴：在源磁贴附近找空位（绝不重叠） =================
 * 只在「当前视图」的坐标系内找位（「全部」页与各分类页各自独立，互不串页）：
 *   1) 以源磁贴所在格子为中心，按切比雪夫半径逐环向外扫，右侧优先、其次下方，
 *      取第一个能完整放下副本（与源磁贴同宽高）的空位 —— 视觉上就贴在原磁贴旁边；
 *   2) 环内找不到时退化为整页自上而下稠密首适配，仍找不到才落到最下方新增一行。
 * 等宽自动布局下不写像素坐标：副本由 grid-auto-flow: row dense 流式排布，本身不会重叠。
 * 返回 { view, placed, x, y, col, row, w, h } 供调用方汇报与断言使用。
 */
function placeCopyNear(copy, src){
  if (!copy || !src) return null;
  var view = currentView();
  var s = step();
  var it = itemRecord(view, copy.id, true);
  it.ready = true;
  it.w = clampSpan(copy.width); it.h = clampSpan(copy.height);

  if (!state.freeLayout) {
    it.placed = false; it.x = 0; it.y = 0;
    copy.x = 0; copy.y = 0; copy.freeLayoutPlaced = false;
    copy.freeLayoutWidth = it.w; copy.freeLayoutHeight = it.h;
    copy.autoLayoutWidth = it.w; copy.autoLayoutHeight = it.h;
    return { view: view, placed: false, free: false, w: it.w, h: it.h };
  }

  var grid = document.getElementById('grid');
  var cols = grid ? gridCols(grid) : 12;
  var occ = {}, maxRow = 0;
  var mark = function(c0, r0, w, h){
    for (var c = c0; c < c0 + w; c++) for (var q = r0; q < r0 + h; q++) occ[q + ':' + c] = 1;
    if (r0 + h - 1 > maxRow) maxRow = r0 + h - 1;
  };
  var free = function(c0, r0, w, h){
    if (c0 < 0 || r0 < 0 || c0 + w > cols) return false;
    for (var c = c0; c < c0 + w; c++) for (var q = r0; q < r0 + h; q++) if (occ[q + ':' + c]) return false;
    return true;
  };

  /* 源磁贴在该视图下的真实落位（视图记录优先，磁贴对象兜底） */
  var srcRec = itemRecord(view, src.id, false);
  var sr = { w: clampSpan(src.width), h: clampSpan(src.height), x: 0, y: 0, placed: false };
  if (srcRec && srcRec.ready === true) {
    sr.w = clampSpan(srcRec.w); sr.h = clampSpan(srcRec.h);
    sr.x = Math.max(0, numOr(srcRec.x, 0)); sr.y = Math.max(0, numOr(srcRec.y, 0));
    sr.placed = srcRec.placed === true;
  } else if (src.freeLayoutPlaced === true) {
    sr.x = Math.max(0, numOr(src.x, 0)); sr.y = Math.max(0, numOr(src.y, 0));
    sr.placed = true;
  }

  /* 占用表：当前视图里除副本之外已落位的所有磁贴（含源磁贴本身） */
  viewLinks(view).forEach(function(l){
    if (l.id === copy.id) return;
    var rec = itemRecord(view, l.id, false);
    var w = clampSpan(l.width), h = clampSpan(l.height), x = 0, y = 0, placed = false;
    if (rec && rec.ready === true) {
      w = clampSpan(rec.w); h = clampSpan(rec.h);
      x = numOr(rec.x, 0); y = numOr(rec.y, 0); placed = rec.placed === true;
    } else {
      x = numOr(l.x, 0); y = numOr(l.y, 0); placed = l.freeLayoutPlaced === true;
    }
    if (!placed) return;
    mark(Math.round(Math.max(0, x) / s), Math.round(Math.max(0, y) / s), w, h);
  });

  var cw = Math.max(1, Math.min(clampSpan(it.w), cols)), ch = clampSpan(it.h);
  var slot = null;
  if (sr.placed) {
    var baseC = Math.round(sr.x / s), baseR = Math.round(sr.y / s);
    var maxR = Math.max(cols, maxRow + ch) + 3;
    for (var r = 1; !slot && r <= maxR; r++) {
      var ring = [];
      for (var dc = -r; dc <= r; dc++) {
        for (var dr = -r; dr <= r; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== r) continue;
          /* 右侧优先（横向代价低），同代价时上方优先，形成「贴右侧 → 贴下方 → 左下」的自然铺开 */
          ring.push({ dc: dc, dr: dr, cost: Math.abs(dr) * 1.0 + Math.abs(dc) * 0.35 + (dr > 0 ? 0.05 : 0) });
        }
      }
      ring.sort(function(a, b){ return a.cost - b.cost; });
      for (var i = 0; i < ring.length; i++) {
        var c0 = baseC + ring[i].dc, r0 = baseR + ring[i].dr;
        if (free(c0, r0, cw, ch)) { slot = { col: c0, row: r0 }; break; }
      }
    }
  }
  if (!slot) {
    for (var row = 0; !slot && row <= maxRow + ch; row++) {
      for (var col = 0; col + cw <= cols; col++) {
        if (free(col, row, cw, ch)) { slot = { col: col, row: row }; break; }
      }
    }
  }
  if (!slot) slot = { col: 0, row: maxRow + 1 };

  it.w = cw; it.h = ch;
  it.x = slot.col * s; it.y = slot.row * s; it.placed = true;
  copy.width = cw; copy.height = ch;
  copy.freeLayoutWidth = cw; copy.freeLayoutHeight = ch;
  copy.autoLayoutWidth = cw; copy.autoLayoutHeight = ch;
  copy.x = it.x; copy.y = it.y; copy.freeLayoutPlaced = true;
  return { view: view, placed: true, free: true, x: it.x, y: it.y, col: slot.col, row: slot.row, w: cw, h: ch };
}

/* ---- 命名空间登记（便于调试与外部扩展） ---- */
window.Binix = window.Binix || {};
window.Binix.freelayout = {
  GAP: GAP, MAX_SPAN: MAX_SPAN, step: step, clampSpan: clampSpan,
  normalize: normalize, applyToGrid: applyToGrid, bindGrid: bindGrid,
  rectAt: rectAt, collidesWith: collidesWith, maxSpanAt: maxSpanAt,
  resolveFreeLayoutCollisions: resolveFreeLayoutCollisions, detectAndPushTiles: detectAndPushTiles,
  packPositions: packPositions, packCategory: packCategory, placeCopyNear: placeCopyNear,
  nearestFreeSlot: nearestFreeSlot, lockLayoutTransition: lockLayoutTransition,
  toggleFreeLayout: toggleFreeLayout,
  /* 视图（页面）维度接口：坐标/尺寸按「全部」页与各分类页分别存取 */
  ALL_VIEW: ALL_VIEW, currentView: currentView, viewLinks: viewLinks,
  loadView: loadView, storeView: storeView, flush: flush, migrateViews: migrateViews,
  exportViews: exportViews, importViews: importViews,
  /* 文件夹（合并/解散）时的视图记录搬移 */
  viewKeyOfLink: viewKeyOfLink, moveViewRecords: moveViewRecords, dropViewRecords: dropViewRecords
};
