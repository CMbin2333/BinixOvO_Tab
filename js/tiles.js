/* BinixOvO Tab · js/tiles.js —— 职责：磁贴与分类：渲染、右键菜单、弹窗表单、增删改、拖拽排序
 * 依赖：core.js, storage.js, icons.js, background.js ｜ 暴露：window.Binix.tiles */

/* V1.1.0：Ctrl / Command + 单击磁贴 → 新窗口打开。悬停提示按平台取键名（macOS 用 ⌘）。
 * 只在生成 title 时拼一次字符串，不引入任何监听，不影响渲染开销。 */
var NEWWIN_TIP = (function(){
  var ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  return /Mac|iPhone|iPad|iPod/i.test(ua) ? '⌘ + 单击在新窗口打开' : 'Ctrl + 单击在新窗口打开';
})();

/* ================= render ================= */
var activeCat = 'all';
var PALETTE = [
  ['#5b8def', '#3a6fd8'], ['#f0806c', '#e05a51'], ['#4cc38a', '#2f9e6a'],
  ['#b07cf0', '#8a56d6'], ['#f2b84b', '#e09a24'], ['#5ac8e8', '#2f9dc4'],
  ['#e06b9c', '#c94b80'], ['#7c8ba1', '#5a6779']
];
function colorOf(seed){
  var s = String(seed || 'x'), h = 0;
  for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
/* hostOf 是纯函数（同一 URL 永远得到同一 host）：加一层记忆，
 * 避免每次重渲染都重新构造 URL 对象、跑一次正则。 */
var hostCache = Object.create(null);
function hostOf(u){
  var k = String(u == null ? '' : u);
  var hit = hostCache[k];
  if (hit !== undefined) return hit;
  var out = '';
  try { out = new URL(k).hostname.replace(/^www\./, ''); } catch (e) { out = ''; }
  hostCache[k] = out;
  return out;
}
/* ================= 「临时收纳」按批次展示（V1.0.9） =================
 * 数据模型：只在「临时收纳」分类的链接上增加可选字段 b='t<毫秒时间戳>'（由 popup 压缩时写入），
 *   cats 结构、顶层状态一律不动 —— 旧数据（无 b）照常渲染，只是归入「早前收纳」批次。
 * 批次索引：不额外落盘一份索引（双写必然出现与链接列表不一致的脏数据），
 *   改为由 state.links 单遍派生的内存索引 batchesOfCat()，每次渲染实时计算，
 *   与链接列表天然一致；renderCats 里一次遍历同时产出「分类计数 + 批次分组」。
 * 视图隔离：批次视图复用所属分类的坐标视图（freelayout.currentView() 仍返回 activeCat），
 *   因此在批次页拖动/缩放的坐标与分类页共享，不会产生第三套布局记录。 */
var LEGACY_BATCH = 'legacy';              /* 无批次标识的历史收纳条目 */
var BATCH_LINK_RE = /^t(\d{10,16})$/;     /* 与 storage.js 的 BATCH_ID_RE 同约定 */
var activeBatch = null;                   /* null=不按批次过滤；'legacy' 或 't<ts>'=只看该批次 */
var catOpen = Object.create(null);        /* 侧栏分类展开态：内存态，默认展开，不为 UI 状态改数据模型 */
var lastBatchIndex = null;                /* 最近一次批次索引快照（供自测/排查） */
var lastShownBatchIndex = null;           /* V1.2.0：经时间范围过滤后真正渲染的批次快照（供自测/排查） */

function pad2(n){ return (n < 10 ? '0' : '') + n; }
function batchIdOf(l){
  if (!l || typeof l.b !== 'string') return LEGACY_BATCH;
  return BATCH_LINK_RE.test(l.b) ? l.b : LEGACY_BATCH;
}
function batchTsOf(key){
  var m = BATCH_LINK_RE.exec(String(key || ''));
  return m ? parseInt(m[1], 10) : 0;
}
function batchTimeText(key){
  var ts = batchTsOf(key);
  if (!ts) return '';
  var d = new Date(ts);
  return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function batchShortName(key){
  return batchTimeText(key) || '早前收纳';
}
function batchLabel(key, n){ return batchShortName(key) + ' · ' + n + ' 项'; }
function batchCat(){
  for (var i = 0; i < state.cats.length; i++) {
    var c = state.cats[i];
    if (c && String(c.name == null ? '' : c.name).trim() === BATCH_CAT_NAME) return c;
  }
  return null;
}
/* 批次索引：单遍分组 → 按时间倒序，「早前收纳」恒排在最后（它最久远，也必须可见可点） */
function batchesOfCat(catId){
  var map = Object.create(null), list = [];
  state.links.forEach(function(l){
    if (!l || l.cat !== catId) return;
    var k = batchIdOf(l);
    if (!map[k]) { map[k] = { key: k, ts: batchTsOf(k), n: 0 }; list.push(map[k]); }
    map[k].n++;
  });
  list.sort(function(a, b){
    if (a.key === LEGACY_BATCH) return 1;
    if (b.key === LEGACY_BATCH) return -1;
    return b.ts - a.ts;
  });
  list.forEach(function(b){ b.label = batchLabel(b.key, b.n); });
  return list;
}
function setActiveBatch(key){
  activeBatch = (typeof key === 'string' && key) ? key : null;
  return activeBatch;
}
function toggleCatSubs(id){
  if (!id) return false;
  catOpen[id] = catOpen[id] !== true;
  renderCats();
  return catOpen[id] === true;
}
/* 批次过滤只作用在具体分类上：「全部」视图始终展示全部磁贴（activeBatch 仅在分类页生效） */
function visibleLinks(){
  if (activeCat === 'all') return state.links;
  var out = state.links.filter(function(l){ return l.cat === activeCat; });
  if (activeBatch) out = out.filter(function(l){ return batchIdOf(l) === activeBatch; });
  return out;
}
/* 文件夹磁贴：由两个磁贴拖拽合并而来，l.folder===true 且 l.items 为条目数组 */
function isFolder(l){ return !!(l && l.folder === true && Array.isArray(l.items)); }
function folderItemCount(l){ return isFolder(l) ? l.items.length : 0; }
function linkOf(id){ return state.links.filter(function(x){ return x.id === id; })[0] || null; }
/* 迷你图标（文件夹磁贴内展示的前几个条目图标） */
function miniIcoHTML(it){
  var host = hostOf(it.url);
  var c = colorOf(host || it.title);
  var letter = esc((String(it.title || host || '?').trim().charAt(0) || '?').toUpperCase());
  var icoAttr = (state.favicon && host) ? " data-h='" + esc(host) + "'" : '';
  return `<span class='folder-mini' style='--c1:${c[0]};--c2:${c[1]}'><span class='tile-ico'${icoAttr}><b>${letter}</b></span></span>`;
}
function folderHTML(l){
  var n = folderItemCount(l);
  var preview = l.items.slice(0, 4).map(miniIcoHTML).join('');
  return `<div class='tile folder${n ? '' : ' is-empty'}' data-id='${esc(l.id)}' data-folder='1' draggable='true'
      title='${esc(l.title)}  ·  ${n} 个条目'
      style='--c1:#7fa8ff;--c2:#a98bff'>
      <span class='folder-badge'>${n}</span>
      <span class='folder-stack${n <= 1 ? ' solo' : ''}'>${preview}</span>
      <span class='tile-name'>${esc(l.title)}</span>
      <span class='tile-host'>${n} 个条目</span>
      <span class='tile-more' role='button' aria-label='更多操作'><svg class='ic'><use href='#i-more'></use></svg></span>
    </div>`;
}
function tileHTML(l, i){
  if (isFolder(l)) return folderHTML(l);
  var host = hostOf(l.url);
  var c = colorOf(host || l.title);
  var letter = esc((String(l.title || host || '?').trim().charAt(0) || '?').toUpperCase());
  var icoAttr = (state.favicon && host) ? " data-h='" + esc(host) + "'" : '';
  return `<a class='tile' href='${esc(l.url)}' data-id='${esc(l.id)}' draggable='true'
      title='${esc(l.title)}  ·  ${esc(l.url)}  ·  ${NEWWIN_TIP}'
      style='--c1:${c[0]};--c2:${c[1]}'>
      <span class='tile-ico'${icoAttr}><b>${letter}</b></span>
      <span class='tile-name'>${esc(l.title)}</span>
      <span class='tile-host'>${esc(host)}</span>
      <span class='tile-more' role='button' aria-label='更多操作'><svg class='ic'><use href='#i-more'></use></svg></span>
    </a>`;
}
function renderCats(){
  if (activeCat !== 'all' && !state.cats.some(function(c){ return c.id === activeCat; })) {
    activeCat = 'all';
    activeBatch = null;   /* 分类被删后批次视图一并退出，避免留下指向不存在分类的过滤条件 */
  }
  /* 各分类计数改为单遍统计：旧实现每个分类都完整 filter 一遍 state.links，
   * 分类数 × 链接数 的重复遍历在主线程上是纯浪费。统计结果与逐类 filter 完全等价。
   * V1.0.9 起这次遍历同时只对「临时收纳」分类再跑一次单遍分组（batchesOfCat），
   * 复杂度仍是 O(链接数)，不随分类数增长。 */
  var catCount = Object.create(null);
  state.links.forEach(function(l){ catCount[l.cat] = (catCount[l.cat] || 0) + 1; });
  var bcat = batchCat();
  var batches = bcat ? batchesOfCat(bcat.id) : [];
  lastBatchIndex = { catId: bcat ? bcat.id : '', batches: batches };
  /* 选中的批次已不存在（批次条目被删空 / 被移到别的分类）：回落到整个分类视图，不留空过滤 */
  if (activeBatch) {
    var alive = false;
    for (var bi = 0; bi < batches.length; bi++) { if (batches[bi].key === activeBatch) { alive = true; break; } }
    if (!alive) activeBatch = null;
  }
  /* V1.2.0：置顶（固定到文件夹顶部）只在渲染顺序上生效，不改 state.cats 物理顺序，
   * 因此既有的分类拖拽排序（reorderCats）与物理顺序依然自洽。 */
  var CO = (window.Binix && window.Binix.collect) || null;
  var orderedCats = CO ? CO.sortCats(state.cats) : state.cats;
  var items = [{ id: 'all', name: '全部', n: state.links.length }].concat(orderedCats.map(function(c){
    return { id: c.id, name: c.name, n: catCount[c.id] || 0, kind: c.kind, parent: c.parent };
  }));
  /* V1.3.3：时间范围选择器已移除，侧栏展示全部批次 */
  var shownBatches = batches;
  lastShownBatchIndex = { catId: bcat ? bcat.id : '', batches: shownBatches };
  $('#cats').innerHTML = items.map(function(c){
    var fixed = c.id === 'all';
    var ic = fixed ? 'i-grid' : (CO ? CO.catIcon(c) : 'i-folder');
    var tid = fixed ? '' : CO.tidCat(c.id);
    var m = fixed ? {} : CO.metaOf(tid);
    /* 「全部」固定首位：不可拖拽排序，也不作为拖放落点 */
    var more = fixed ? '' : `<button class='cat-more' data-catmenu='${esc(c.id)}' aria-label='分类操作'><svg class='ic'><use href='#i-more'></use></svg></button>`;
    var dragAttr = fixed ? '' : " draggable='true'";
    var tip = fixed ? '' : " title='拖动可调整分类顺序 · 把磁贴拖到这里可移入该分类 · 右键打开完整菜单'";
    /* 批次分类：带展开箭头，默认收起；点击整行即「选中该分类 + 展开/收起批次」 —— 箭头与整行同一行为，
       不必额外记住「要点箭头」这种隐藏操作 */
    var isBatchCat = !fixed && !!bcat && c.id === bcat.id && batches.length > 0;
    /* 默认收起：首次点击父项即「选中该分类 + 展开批次」，不用先点开再点分类 */
    var open = isBatchCat && catOpen[c.id] === true;
    var caret = isBatchCat
      ? `<button class='cat-expand' data-catexp='${esc(c.id)}' aria-label='${open ? '收起收纳批次' : '展开收纳批次'}' aria-expanded='${open ? 'true' : 'false'}'><svg class='ic'><use href='#i-chev'></use></svg></button>`
      : '';
    var subsAttr = isBatchCat ? " data-catsubs='1'" : '';
    var stateCls = (m.pin ? ' is-pin' : '') + (m.lock ? ' is-locked' : '') + (m.archived ? ' is-archived' : '');
    /* 分组内的子项缩进展示（parent 字段可选，缺失即旧数据，不影响渲染） */
    var childOf = (!fixed && c.parent && state.cats.some(function(x){ return x.id === c.parent; })) ? c.parent : '';
    var childCls = childOf ? ' is-child' : '';
    var row = `<div class='cat${c.id === activeCat ? ' active' : ''}${fixed ? ' cat-fixed' : ''}${isBatchCat ? ' cat-has-subs' + (open ? ' is-open' : '') : ''}${stateCls}${childCls}' data-cat='${esc(c.id)}'${childOf ? " data-parentcat='" + esc(childOf) + "'" : ''} role='button' tabindex='0'${dragAttr}${subsAttr}${tip}>
      <svg class='ic'><use href='#${ic}'></use></svg>
      <span class='cat-name'>${esc(c.name)}</span>
      ${fixed ? '' : CO.badgeHTML(tid)}
      <span class='cat-count'>${c.n}</span>
      ${caret}${more}
    </div>`;
    if (!open) return row;
    /* 批次子项与分类行是兄弟节点（不嵌套）：避免 #cats 的 .cat 点击判定被冒泡串到父项 */
    var subs = shownBatches.map(function(b){
      var act = activeCat === c.id && activeBatch === b.key;
      var btid = CO.tidBatch(c.id, b.key);
      var bm = CO.metaOf(btid);
      var bcls = (bm.lock ? ' is-locked' : '') + (bm.archived ? ' is-archived' : '') + (bm.star ? ' is-star' : '');
      return `<div class='cat-batch${act ? ' active' : ''}${bcls}' data-batchcat='${esc(c.id)}' data-batch='${esc(b.key)}' role='button' tabindex='0' title='只看这一批收纳的磁贴 · 右键打开完整菜单 · 可拖出升级为独立分类' draggable='true'><span class='cb-dot'></span><span class='cat-name'>${esc(CO ? CO.batchNameOf(c.id, b) : b.label)}</span>${CO.badgeHTML(btid)}<button class='cb-more' data-batchmenu='${esc(c.id)}' data-batchkey='${esc(b.key)}' aria-label='批次操作'><svg class='ic'><use href='#i-more'></use></svg></button></div>`;
    }).join('');
    /* 范围内无批次时给出明确空态，而不是一片空白让人以为数据丢了 */
    var emptyTip = shownBatches.length ? '' : "<div class='cat-batch-empty'>当前时间范围内没有收纳批次</div>";
    return row + `<div class='cat-subs'>${subs}${emptyTip}</div>`;
  }).join('');
}
/* ================= 整页进入动画（按行错峰，总时长封顶） =================
 * 规则：整页所有磁贴都参与，不设条数上限；
 *       渲染后实测每块磁贴的真实位置归行（等宽网格与自由排版绝对定位通用），
 *       行号决定主延时、行内列序只做小幅偏移，末块启动延时不超 ENTER_CAP(400ms)。*/
var ENTER_CAP = 400;        /* 最后一个磁贴的启动延时上限(ms) */
var ENTER_ROW_STEP = 22;    /* 每下移一行新增的延时(ms) */
var ENTER_COL_STEP = 5;     /* 同一行内相邻列的小幅偏移(ms) */
var ENTER_COL_MAX = 6;      /* 行内偏移最多叠加几档 */
var enterSkipOnce = false;  /* 交互反馈类重渲染：重建 DOM 但不重播入场动画 */
var lastEnterInfo = null;   /* 最近一次入场动画计算结果的快照（供自测/排查） */

function prefersReducedMotion(){
  try {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) { return false; }
}
/* ================= 超长标题滚动播放（跑马灯） =================
 * 只在「渲染时」测量一次是否溢出：读阶段一次性读完所有 .tile-name 的宽度，再进入写阶段，
 * 全程不用 requestAnimationFrame、不在动画过程中读 offsetWidth，不引入逐帧样式写入。
 * 未溢出 → 不加类名、不复制文本，保持原省略号截断与零额外 DOM；
 * 已溢出 → 复制一份文本（首尾相接），由 CSS 关键帧整体左移「文本宽 + 间距」，
 *          位移结束时第二份正好落在第一份起点，循环无缝衔接。*/
var MQ_SPEED = 46;      /* 滚动速度(px/s)：46px/s 接近舒适阅读速度，调大更快 */
var MQ_GAP = 28;        /* 首尾两份文案之间的留白(px)，与 CSS --mq-gap 默认值保持一致 */
var MQ_MIN_MS = 5200;   /* 单次循环最短时长(ms)：短标题也不至于滚得过快 */
var MQ_MAX_MS = 26000;  /* 单次循环最长时长(ms)：超长标题也不至于慢到像卡住 */
var lastMqInfo = null;  /* 最近一次测量的结果快照（供自测/排查） */

function mqReset(el){
  var t = el.getAttribute('data-mq-text');
  if (t !== null) el.textContent = t;
  el.classList.remove('mq');
  el.style.removeProperty('--mq-shift');
  el.style.removeProperty('--mq-dur');
  el.style.removeProperty('--mq-gap');
  el.removeAttribute('data-mq-text');
  el.removeAttribute('data-mq-w');
}
function mqApply(el, text, natural){
  var shift = Math.ceil(natural) + MQ_GAP;          /* 一次循环的位移 = 文本宽 + 间距 */
  var ms = Math.round(shift / MQ_SPEED * 1000);     /* 匀速：位移越大时长越长 */
  if (ms < MQ_MIN_MS) ms = MQ_MIN_MS;
  if (ms > MQ_MAX_MS) ms = MQ_MAX_MS;
  var naturalPx = Math.ceil(natural);
  /* 已经按同一几何量跑着的节点不再重写 DOM：innerHTML 重建会让 CSS 动画从头开始，
   * 重渲染（如尺寸复测、静默刷新）时表现为文字「跳回起点」 */
  if (el.classList.contains('mq') &&
      el.getAttribute('data-mq-w') === String(naturalPx) &&
      el.style.getPropertyValue('--mq-shift') === shift + 'px' &&
      el.style.getPropertyValue('--mq-dur') === ms + 'ms') {
    return { shift: shift, ms: ms, natural: naturalPx, kept: true };
  }
  var safe = esc(text);
  el.setAttribute('data-mq-text', text);            /* 留原文：让「放得下」时能无痕还原 */
  el.setAttribute('data-mq-w', String(naturalPx));
  el.style.setProperty('--mq-gap', MQ_GAP + 'px');  /* 间距与位移同源，避免 CSS 默认值与常量不一致破坏无缝 */
  el.style.setProperty('--mq-shift', shift + 'px');
  el.style.setProperty('--mq-dur', ms + 'ms');
  /* 第二份文案纯视觉补位：aria-hidden 保证读屏只念一遍 */
  el.innerHTML = "<span class='tn-t'>" + safe + "</span><span class='tn-t' aria-hidden='true'>" + safe + "</span>";
  el.classList.add('mq');
  return { shift: shift, ms: ms, natural: naturalPx };
}
function applyMarqueeTitles(grid){
  var info = { checked: 0, active: 0, reset: 0, reduced: prefersReducedMotion(), speed: MQ_SPEED, gap: MQ_GAP, items: [] };
  lastMqInfo = info;
  if (!grid) return info;
  var nodes = [].slice.call(grid.querySelectorAll('.tile-name'));
  if (!nodes.length) return info;
  info.checked = nodes.length;
  if (info.reduced) {   /* 系统开启「减弱动效」：保持原省略号截断，不复制文本也不加动画 */
    nodes.forEach(function(el){ if (el.classList.contains('mq')) { mqReset(el); info.reset++; } });
    return info;
  }
  /* 读阶段：读宽与读文本都放这里，写阶段再统一改 DOM，避免读写交替触发强制同步布局 */
  var plans = nodes.map(function(el){
    var had = el.classList.contains('mq');
    return {
      el: el, had: had, view: el.clientWidth,
      text: had ? (el.getAttribute('data-mq-text') || '') : String(el.textContent || ''),
      /* 已处理过的节点复用上次记下的自然宽度，避免读到「两份文案」拼起来的宽度 */
      natural: had ? (parseFloat(el.getAttribute('data-mq-w')) || 0) : el.scrollWidth
    };
  });
  /* 写阶段 */
  plans.forEach(function(p){
    if (!p.text) { if (p.had) { mqReset(p.el); info.reset++; } return; }
    if (p.natural <= p.view + 1) {                 /* 放得下：保持静止、零额外 DOM */
      if (p.had) { mqReset(p.el); info.reset++; }
      return;
    }
    var r = mqApply(p.el, p.text, p.natural);
    info.active++;
    if (r.kept) info.kept = (info.kept || 0) + 1;
    info.items.push({ text: p.text, view: p.view, natural: r.natural, shift: r.shift, ms: r.ms, kept: !!r.kept });
  });
  return info;
}
function staggerEnter(grid, animate){
  var nodes = grid ? [].slice.call(grid.querySelectorAll('.tile')) : [];
  var info = { tiles: nodes.length, animated: false, rows: 0, cols: 0, step: 0,
    cap: ENTER_CAP, reduced: prefersReducedMotion(), scope: grid && grid.classList.contains('free-mode') ? 'free' : 'grid' };
  lastEnterInfo = info;
  if (!nodes.length) return info;
  if (info.reduced || animate === false) {
    nodes.forEach(function(n){ n.classList.remove('enter'); n.style.removeProperty('--d'); });
    info.reason = info.reduced ? 'prefers-reduced-motion' : 'quiet-render';
    return info;
  }
  /* 归行：优先用磁贴的「目标坐标」聚类，2px 容差吸收亚像素误差。
   * 自由排版（绝对定位）下 left/top 带 transition，刚插进 DOM 时 offsetTop 仍停在过渡起点，
   * 直接读会误判成同一行，所以这里优先读 inline left/top 的目标值，读不到再退回 offset*。 */
  var freeScope = !!(grid && grid.classList.contains('free-mode'));
  function posOf(n){
    if (freeScope) {
      var sl = parseFloat(n.style.left), st = parseFloat(n.style.top);
      return { left: isFinite(sl) ? sl : n.offsetLeft, top: isFinite(st) ? st : n.offsetTop };
    }
    return { left: n.offsetLeft, top: n.offsetTop };
  }
  var rowTops = [], buckets = [];
  /* 位置只读一次并随节点一起入桶：旧实现把 posOf() 写在 sort 的比较函数里，
   * 排序过程会对同一块磁贴重复读 offsetLeft/offsetTop（都是强制布局查询），
   * 磁贴多时按 n log n 次增长。这里每块只读一次，归行与列序结果完全一致。 */
  nodes.forEach(function(n){
    var p = posOf(n), top = p.top, k = -1;
    for (var r = 0; r < rowTops.length; r++) { if (Math.abs(rowTops[r] - top) <= 2) { k = r; break; } }
    if (k < 0) { k = rowTops.length; rowTops.push(top); buckets.push([]); }
    buckets[k].push({ n: n, left: p.left });
  });
  var order = rowTops.map(function(t, r){ return r; }).sort(function(a, b){ return rowTops[a] - rowTops[b]; });
  var rows = order.length, maxCol = 0;
  var colSpan = ENTER_COL_MAX * ENTER_COL_STEP;
  var step = rows > 1 ? Math.min(ENTER_ROW_STEP, Math.max(0, (ENTER_CAP - colSpan) / (rows - 1))) : 0;
  order.forEach(function(bi, row){
    var rowNodes = buckets[bi].sort(function(a, b){ return a.left - b.left; });
    if (rowNodes.length > maxCol) maxCol = rowNodes.length;
    rowNodes.forEach(function(ent, col){
      var n = ent.n;
      var d = Math.round(row * step) + Math.min(col, ENTER_COL_MAX) * ENTER_COL_STEP;
      if (d > ENTER_CAP) d = ENTER_CAP;
      n.style.setProperty('--d', d + 'ms');   /* 先写延时，再加 enter，保证动画以正确延时创建 */
      n.classList.add('enter');
    });
  });
  info.animated = true; info.rows = rows; info.cols = maxCol; info.step = Math.round(step * 10) / 10;
  return info;
}
/* ================= 分类切换转场（退场淡出 + 错峰入场） =================
 * 硬约束：
 *  1) 只动 opacity / transform，绝不写 left/top/width/height —— 布局与磁贴坐标零变化，
 *     自由排版下各分类的独立位置与尺寸保持原样；
 *  2) 幽灵层（旧内容快照）里不保留任何会触发网络的图片（data:/blob: 除外），
 *     转场窗口内图标只做本地缓存同步回填，既不请求 favicon 也不改写真实磁贴的 img src；
 *  3) 连续点击可打断：每次切换先清理上一轮（幽灵层 / 类名 / 定时器 / --sd），以最后一次为准；
 *  4) prefers-reduced-motion：直接退化为无动画切换。 */
var SW_OUT_MS = 120;                                   /* 旧内容退场时长 */
var SW_IN_MS = 190;                                    /* 新内容单块入场时长 */
var SW_BASE_MS = 56;                                   /* 入场首档延时（与退场重叠形成交叉淡化） */
var SW_STEP_MS = 10;                                   /* 同排每列递增 */
var SW_ROW_MS = 12;                                    /* 每行递增 */
var SW_COL_MAX = 4;                                    /* 列方向最多叠加几档 */
var SW_DELAY_MAX = 48;                                 /* 错峰上限 */
var SW_TOTAL_MS = SW_BASE_MS + SW_DELAY_MAX + SW_IN_MS; /* ≈294ms，落在 200~320ms 区间 */

var swapSeq = 0;        /* 转场代次：连续点击时让旧一轮的收尾回调失效 */
var swapTimer = 0;      /* 收尾定时器（单例，不堆积） */
var swapGhost = null;   /* 当前幽灵层节点 */
var lastSwapInfo = null;/* 最近一次转场快照（供自测/排查） */

function swapClear(){
  if (swapTimer) { clearTimeout(swapTimer); swapTimer = 0; }
  var grid = $('#grid');
  if (grid) {
    grid.classList.remove('switching');
    $$('.tile.swap-in', grid).forEach(function(n){
      n.classList.remove('swap-in');
      n.style.removeProperty('--sd');
    });
  }
  if (swapGhost && swapGhost.parentNode) swapGhost.parentNode.removeChild(swapGhost);
  swapGhost = null;
}
/* 旧内容快照：按实测屏幕矩形把每块磁贴绝对定位复制到幽灵层，
 * 不参与布局（绝对定位脱离 grid 流），因此不会造成任何位移或空白帧。 */
function swapSnapshot(grid){
  var nodes = grid ? $$('.tile', grid) : [];
  if (!nodes.length) return null;
  var box = grid.getBoundingClientRect();
  var ox = box.left + grid.clientLeft, oy = box.top + grid.clientTop;
  var frag = document.createDocumentFragment(), kept = 0, noimg = 0;
  nodes.forEach(function(t){
    var r = t.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var c = t.cloneNode(true);
    c.classList.remove('enter', 'swap-in', 'dragging', 'is-free-dragging', 'is-resizing', 'selected');
    c.classList.add('ghost-tile');
    c.removeAttribute('data-id');
    c.removeAttribute('data-wait');
    c.style.cssText = 'position:absolute;left:' + (r.left - ox) + 'px;top:' + (r.top - oy) +
      'px;width:' + r.width + 'px;height:' + r.height + 'px;margin:0;';
    /* 克隆节点里只保留本地图片（data:/blob:）：它们永远不会产生网络请求；
     * 远程 http(s) 图标在幽灵层降级为首字母色块，彻底杜绝「克隆引发图标再请求」。 */
    $$('img', c).forEach(function(im){
      var src = im.getAttribute('src') || '';
      if (src.indexOf('data:') === 0 || src.indexOf('blob:') === 0) return;
      var cell = im.parentNode;
      if (cell) { cell.removeChild(im); if (cell.classList) cell.classList.remove('has-img'); }
      noimg++;
    });
    frag.appendChild(c); kept++;
  });
  return kept ? { frag: frag, kept: kept, noimg: noimg } : null;
}
/* 错峰延时：与 staggerEnter 同思路（按目标坐标归行、行内按列排序），但整体更短更克制 */
function swapDelays(grid, nodes){
  var out = new Array(nodes.length);
  for (var z = 0; z < out.length; z++) out[z] = 0;
  if (!nodes.length) return out;
  var freeScope = !!(grid && grid.classList.contains('free-mode'));
  function posOf(n){
    if (freeScope) {
      var sl = parseFloat(n.style.left), st = parseFloat(n.style.top);
      return { left: isFinite(sl) ? sl : n.offsetLeft, top: isFinite(st) ? st : n.offsetTop };
    }
    return { left: n.offsetLeft, top: n.offsetTop };
  }
  var rowTops = [], buckets = [];
  nodes.forEach(function(n){
    var p = posOf(n), k = -1;
    for (var r = 0; r < rowTops.length; r++) { if (Math.abs(rowTops[r] - p.top) <= 2) { k = r; break; } }
    if (k < 0) { k = rowTops.length; rowTops.push(p.top); buckets.push([]); }
    buckets[k].push(n);
  });
  var order = rowTops.map(function(t, i){ return i; }).sort(function(a, b){ return rowTops[a] - rowTops[b]; });
  order.forEach(function(bi, row){
    buckets[bi].sort(function(a, b){ return posOf(a).left - posOf(b).left; }).forEach(function(n, col){
      var d = row * SW_ROW_MS + Math.min(col, SW_COL_MAX) * SW_STEP_MS;
      if (d > SW_DELAY_MAX) d = SW_DELAY_MAX;
      var idx = nodes.indexOf(n);
      if (idx >= 0) out[idx] = d;
    });
  });
  return out;
}
var lastGridHTML = null;   /* 上一次写入 #grid 的 HTML 快照：内容一致时跳过整表重建 */
function renderGrid(opts){
  /* 任何一次重建都先收掉未完成的转场，避免幽灵层/临时类名残留（转场自身会先清理再调用） */
  if (swapGhost || swapTimer) swapClear();
  var animate = !(opts && opts.animate === false) && !enterSkipOnce;
  enterSkipOnce = false;
  var arr = visibleLinks();
  /* 热刷新不播放入场动画：图标本地缓存命中率足够高时，磁贴与图标同帧即刻呈现，
   * 避免每次刷新都出现「淡入 → 图标」的视觉重载感（首次冷启动仍保留错峰入场）。 */
  if (animate && arr.length && window.Binix && window.Binix.icons && window.Binix.icons.icoWarmRatio) {
    try {
      if (window.Binix.icons.icoWarmRatio(arr) >= 0.8) { animate = false; window.__enterSkippedWarm = true; }
    } catch (e) {}
  }
  var grid = $('#grid');
  var html = arr.map(tileHTML).join('');
  /* 跳过无意义的整表重建（性能优化点）：静默渲染（animate=false）时，若本次生成的 HTML
   * 与上一次完全一致、且现有子节点数量一致，说明 DOM 结构没有变化（常见于切换开关、
   * 主题、批量模式等「数据未变但要重绘」的路径）。此时沿用现有节点，避免
   * innerHTML 整表销毁重建带来的样式重算、布局抖动与图标重新回填。
   * 结构有差异（含转场幽灵层残留）时照旧整表重建，行为与旧实现一致。 */
  var canReuse = (html === lastGridHTML) && animate === false &&
    grid.childElementCount === arr.length && !grid.classList.contains('switching');
  if (!canReuse) {
    grid.innerHTML = html;
    lastGridHTML = html;
  }
  if (window.Binix && window.Binix.freelayout) window.Binix.freelayout.applyToGrid(grid, arr);
  else grid.classList.remove('free-mode');
  /* 尺寸/位置都已落到 DOM 后再测一次标题是否溢出：只在此处测量，渲染后不再复核，
   * 也不在动画播放期间读尺寸，因此不影响 V1.0.2 的渲染性能优化路径。 */
  applyMarqueeTitles(grid);
  staggerEnter(grid, animate);
  $('#empty').classList.toggle('show', arr.length === 0);
  var cur = activeCat === 'all' ? null : state.cats.filter(function(c){ return c.id === activeCat; })[0];
  /* 批次视图下标题带上批次名（如「临时收纳 · 11-24 14:05」），让主区域自己说清在看哪一批；
     计数同时给出「本批次 / 该分类总数」，与侧栏父项上的总数互相印证。 */
  var curBatchKey = (cur && activeBatch) ? activeBatch : null;
  $('#catTitle').textContent = cur
    ? (curBatchKey ? cur.name + ' · ' + batchShortName(curBatchKey) : cur.name)
    : '全部';
  $('#catCount').textContent = activeCat === 'all'
    ? arr.length + ' 个磁贴'
    : (curBatchKey
      ? arr.length + ' 个磁贴 · 本批次（该分类共 ' + state.links.filter(function(l){ return l.cat === activeCat; }).length + ' 个）'
      : arr.length + ' 个磁贴 · 共 ' + state.links.length + ' 个');
  if (!arr.length) {
    $('#emptyTitle').textContent = state.links.length ? '这个分类还没有磁贴' : '开始搭建你的新标签页';
    $('#emptyDesc').textContent = state.links.length
      ? '可以在导入书签时自动归类，或编辑已有磁贴把它移动到当前分类。'
      : '导入浏览器书签即可自动生成分类，也可以手动添加常用网站。';
  }
  /* 转场路径只做同步缓存回填：动画窗口内不发图标请求（网络补抓由 renderGridSwap 结束时触发） */
  if (opts && opts.syncIcons && window.Binix && window.Binix.icons && window.Binix.icons.icoApplyCached) {
    window.Binix.icons.icoApplyCached();
  } else {
    icoApplyGrid();
  }
  /* 重建 DOM 后重新套用批量操作的勾选态 / 拖拽禁用标记（多选模式下重渲染不丢选中） */
  if (window.Binix && window.Binix.batch) window.Binix.batch.sync();
}
/* 分类切换转场：旧内容幽灵层淡出 + 新内容错峰淡入，仅动 opacity / transform。
 * 转场窗口内图标只做「本地缓存同步回填」，不发任何网络请求，也不二次改写真实磁贴的 img src。 */
function renderGridSwap(){
  var grid = $('#grid');
  var reduced = prefersReducedMotion();
  if (!grid || reduced) {
    swapClear();
    renderGrid({ animate: false });
    lastSwapInfo = { animated: false, reason: reduced ? 'prefers-reduced-motion' : 'no-grid',
      totalMs: 0, outMs: 0, inMs: 0, ghostTiles: 0, newTiles: grid ? $$('.tile', grid).length : 0 };
    return lastSwapInfo;
  }
  swapClear();                                     /* 打断上一轮：以最后一次点击为准，不排队不叠加 */
  var seq = ++swapSeq;
  var snap = swapSnapshot(grid);
  grid.classList.add('switching');                 /* 给幽灵层一个定位上下文 */
  renderGrid({ animate: false, syncIcons: true }); /* 新内容：不播入场动画，图标仅本地缓存回填 */
  if (snap && snap.frag) {
    var gh = document.createElement('div');
    gh.className = 'grid-ghost';
    gh.setAttribute('aria-hidden', 'true');
    gh.appendChild(snap.frag);
    grid.appendChild(gh);                          /* 与新磁贴同帧入列：交叉淡化，不出现空白帧 */
    swapGhost = gh;
  }
  var nodes = $$('.tile', grid);
  var delays = swapDelays(grid, nodes);
  nodes.forEach(function(n, i){
    n.style.setProperty('--sd', delays[i] + 'ms'); /* 先写延时再加类，保证动画以正确延时创建 */
    n.classList.add('swap-in');
  });
  lastSwapInfo = { animated: true, seq: seq, totalMs: SW_TOTAL_MS, outMs: SW_OUT_MS, inMs: SW_IN_MS,
    baseMs: SW_BASE_MS, maxDelay: delays.length ? Math.max.apply(null, delays) : 0,
    ghostTiles: snap ? snap.kept : 0, ghostNoImg: snap ? snap.noimg : 0,
    newTiles: nodes.length, free: grid.classList.contains('free-mode') };
  swapTimer = setTimeout(function(){
    swapTimer = 0;
    if (seq === swapSeq) swapClear();               /* 结束态干净：无幽灵层、无残留类名与 --sd */
    icoApplyGrid();                                 /* 动画结束才允许图标网络补抓：动画窗口内 0 请求 */
  }, SW_TOTAL_MS + 60);
  return lastSwapInfo;
}
function render(){ renderCats(); renderGrid(); }
/* 交互反馈类重渲染（拖拽落位、Ctrl 缩放提交、尺寸滑杆等）：只重建 DOM，不重播入场动画 */
function renderGridQuiet(){ renderGrid({ animate: false }); }

/* ================= context menu ================= */
var ctxItems = [];
/* ---- V1.2.8：右键菜单定位（视口四边翻转 + 夹取 + 内容超长内部滚动） ---- */
var CTX_PAD = 8;          /* 与视口边缘保留的安全边距 */
var CTX_OFF = 6;          /* 菜单与锚点元素之间的间隙 */
var ctxAnchor = null;     /* 当前锚点：{ el } 或 { x, y } */
var ctxFlipX = false, ctxFlipY = false;
function ctxViewport(){
  /* visualViewport 在浏览器缩放、软键盘弹出时比 innerWidth/innerHeight 更贴近真实可视区 */
  var vv = window.visualViewport;
  var ox = vv ? vv.offsetLeft : 0, oy = vv ? vv.offsetTop : 0;
  var w = vv ? vv.width : window.innerWidth, h = vv ? vv.height : window.innerHeight;
  return { left: ox + CTX_PAD, top: oy + CTX_PAD, right: ox + w - CTX_PAD, bottom: oy + h - CTX_PAD };
}
function placeMenu(){
  var ctx = $('#ctx');
  if (!ctx || !ctxAnchor) return;
  var vp = ctxViewport();
  var availW = Math.max(120, vp.right - vp.left);
  var availH = Math.max(120, vp.bottom - vp.top);
  /* 内容超长时改为菜单内部滚动：先按可视区限制尺寸再测量，避免用超高内容算位置把菜单顶到视口外 */
  ctx.style.maxWidth = availW + 'px';
  ctx.style.maxHeight = availH + 'px';
  var w = ctx.offsetWidth, h = ctx.offsetHeight;   /* offset* 不受进场缩放影响，量的是布局尺寸 */
  var a = ctxAnchor, l, t;
  if (a.el && a.el.getBoundingClientRect){
    var b = a.el.getBoundingClientRect();
    if (!b.width && !b.height) { closeMenu(); return; }                   /* 锚点已被移除/折叠 */
    if (b.bottom < vp.top || b.top > vp.bottom || b.right < vp.left || b.left > vp.right) { closeMenu(); return; }  /* 锚点滚出视口 */
    l = b.right - w; t = b.bottom + CTX_OFF;                              /* 默认：菜单右下角贴锚点右下角 */
    if (l + w > vp.right) { ctxFlipX = true; l = b.left; }                /* 右溢出 → 向左展开 */
    if (t + h > vp.bottom) { ctxFlipY = true; t = b.top - CTX_OFF - h; }  /* 下溢出 → 向上展开 */
  } else {
    l = a.x; t = a.y;
    if (l + w > vp.right) { ctxFlipX = true; l = a.x - w; }
    if (t + h > vp.bottom) { ctxFlipY = true; t = a.y - h; }
  }
  /* 最后统一夹取到安全边距内：窄屏/超长时贴边显示，溢出量交给内部滚动消化 */
  l = Math.min(Math.max(l, vp.left), Math.max(vp.left, vp.right - w));
  t = Math.min(Math.max(t, vp.top), Math.max(vp.top, vp.bottom - h));
  ctx.style.left = Math.round(l) + 'px';
  ctx.style.top = Math.round(t) + 'px';
  /* 进场缩放的原点跟随实际展开方向，翻转后仍从锚点一侧长出 */
  ctx.style.transformOrigin = (ctxFlipX ? 'right' : 'left') + ' ' + (ctxFlipY ? 'bottom' : 'top');
}
function onCtxViewport(e){
  var ctx = $('#ctx');
  if (!ctx || !ctx.classList.contains('show')) return;
  /* 菜单自身的内部滚动不需要重新定位（锚点没动）；先确认 target 是元素节点，
   * 避免 resize 事件的 target 为 window、scroll 事件 target 为 document 时 contains 抛 TypeError */
  if (e && e.target && e.target.nodeType === 1 && ctx.contains(e.target)) return;
  placeMenu();
}
function bindCtxViewport(){
  window.addEventListener('resize', onCtxViewport, { passive: true });
  window.addEventListener('scroll', onCtxViewport, true);
  if (window.visualViewport){
    window.visualViewport.addEventListener('resize', onCtxViewport);
    window.visualViewport.addEventListener('scroll', onCtxViewport);
  }
}
function unbindCtxViewport(){
  window.removeEventListener('resize', onCtxViewport, { passive: true });
  window.removeEventListener('scroll', onCtxViewport, true);
  if (window.visualViewport){
    window.visualViewport.removeEventListener('resize', onCtxViewport);
    window.visualViewport.removeEventListener('scroll', onCtxViewport);
  }
}
function openMenu(items, pos){
  ctxItems = items;
  var ctx = $('#ctx');
  /* V1.2.0：菜单项支持可选字段 sep（分隔线）、ic（symbol id）、tip（悬停说明）、disabled（置灰不可点）。
   * V1.2.8：所有项统一走 .ci-l 容器，无图标项补等宽占位，保证图标列与文字起点对齐。 */
  var hasIcon = false;
  items.forEach(function(it){ if (!it.sep && it.ic) hasIcon = true; });
  ctx.innerHTML = items.map(function(it, i){
    if (it.sep) return "<div class='ctx-sep' role='separator'></div>";
    var tick = it.active ? `<svg class='ic ci-tick' aria-hidden='true'><use href='#i-check'></use></svg>` : '';
    /* 整份菜单都没有图标时不做缩进；只要有一项带图标，其余项补等宽占位，文字起点保持一致 */
    var lead = it.ic ? `<svg class='ic' aria-hidden='true'><use href='#${esc(it.ic)}'></use></svg>` : (hasIcon ? "<span class='ci-gap' aria-hidden='true'></span>" : '');
    var tipAttr = (it.tip && it.tip !== 'danger') ? ` title='${esc(it.tip)}'` : '';
    var main = `<span class='ci-l'>${lead}<span class='ci-t'>${esc(it.label)}</span></span>`;
    return `<button class='ctx-item${it.danger ? ' danger' : ''}${it.disabled ? ' is-disabled' : ''}' data-i='${i}'${tipAttr}${it.disabled ? " disabled aria-disabled='true'" : ''}>${main}${tick}</button>`;
  }).join('');
  ctxAnchor = pos || { x: 24, y: 120 };
  ctxFlipX = false; ctxFlipY = false;
  placeMenu();                       /* 先定好位再显示，避免在默认位置闪一帧 */
  ctx.classList.add('show');
  bindCtxViewport();
  /* V1.3.1：菜单显示期间接管键盘（↑/↓ 高亮、Enter/Space 执行、Esc 关闭）；先清掉上一轮残留高亮 */
  ctxMark(null);
  bindCtxKeys();
  ctx.addEventListener('pointermove', onCtxPointerMove);
  setTimeout(function(){ document.addEventListener('pointerdown', onDocDown, true); }, 0);
}
function onDocDown(e){
  var ctx = $('#ctx');
  if (!ctx.contains(e.target)) closeMenu();
}
function closeMenu(){
  var ctx = $('#ctx');
  if (!ctx) return;
  ctx.classList.remove('show');
  ctxAnchor = null;
  ctx.style.maxWidth = '';
  ctx.style.maxHeight = '';
  unbindCtxViewport();
  document.removeEventListener('pointerdown', onDocDown, true);
  /* V1.3.1：解除键盘接管并清掉高亮，避免下次打开残留 */
  unbindCtxKeys();
  ctx.removeEventListener('pointermove', onCtxPointerMove);
  var act = ctx.querySelectorAll('.ctx-item.is-active');
  for (var i = 0; i < act.length; i++) act[i].classList.remove('is-active');
}

/* ---- V1.3.1：右键菜单键盘导航与高亮 ----
 * 只为让键盘（↑/↓）移动高亮时得到与鼠标悬浮完全一致的视觉，不改动菜单结构、定位与点击链路：
 * 高亮项统一打 .is-active，样式与 .ctx-item:hover 同源（css/v131.css）；
 * Enter/Space 直接调用该按钮的 click()，仍然走 app.js 里既有的 #ctx 事件委托，执行逻辑零改动。 */
var ctxKeysBound = false;
function ctxNavList(){
  var ctx = $('#ctx');
  if (!ctx) return [];
  return Array.prototype.slice.call(ctx.querySelectorAll('.ctx-item:not(.is-disabled)'));
}
function ctxActive(){
  var ctx = $('#ctx');
  return ctx ? ctx.querySelector('.ctx-item.is-active') : null;
}
function ctxMark(btn){
  var ctx = $('#ctx');
  if (!ctx) return;
  var old = ctx.querySelectorAll('.ctx-item.is-active');
  for (var i = 0; i < old.length; i++) old[i].classList.remove('is-active');
  if (!btn) return;
  btn.classList.add('is-active');
  /* 菜单内容超长时把高亮项滚进菜单自己的滚动区；block:nearest 不会拖动外层不可滚的容器 */
  if (btn.scrollIntoView) btn.scrollIntoView({ block: 'nearest' });
}
function ctxMove(step){
  var list = ctxNavList();
  if (!list.length) return;
  var cur = ctxActive();
  var i = cur ? list.indexOf(cur) : -1;
  var n;
  if (i < 0) n = step > 0 ? 0 : list.length - 1;
  else n = (i + step + list.length) % list.length;   /* 首尾循环，长菜单不用反复按到头 */
  ctxMark(list[n]);
}
function onCtxKey(e){
  var ctx = $('#ctx');
  if (!ctx || !ctx.classList.contains('show')) return;
  var k = e.key;
  if (k === 'ArrowDown' || k === 'Down'){ e.preventDefault(); ctxMove(1); return; }
  if (k === 'ArrowUp' || k === 'Up'){ e.preventDefault(); ctxMove(-1); return; }
  if (k === 'Home'){ e.preventDefault(); var first = ctxNavList(); if (first.length) ctxMark(first[0]); return; }
  if (k === 'End'){ e.preventDefault(); var last = ctxNavList(); if (last.length) ctxMark(last[last.length - 1]); return; }
  if (k === 'Enter' || k === ' ' || k === 'Spacebar'){
    var cur = ctxActive();
    if (!cur) return;                 /* 没有高亮项时把 Enter 留给页面默认行为 */
    e.preventDefault();
    cur.click();
    return;
  }
  if (k === 'Escape' || k === 'Esc'){ e.preventDefault(); closeMenu(); }
}
function bindCtxKeys(){
  if (ctxKeysBound) return;
  ctxKeysBound = true;
  /* 捕获阶段拦截，保证菜单打开时 ↑/↓ 不被搜索栏等页内快捷键先吃掉 */
  document.addEventListener('keydown', onCtxKey, true);
}
function unbindCtxKeys(){
  if (!ctxKeysBound) return;
  ctxKeysBound = false;
  document.removeEventListener('keydown', onCtxKey, true);
}
/* 鼠标移动时撤销键盘高亮：两种高亮不并存，避免同时亮起两块 */
function onCtxPointerMove(e){
  if (e.pointerType && e.pointerType !== 'mouse') return;   /* 触屏不参与 */
  var t = e.target;
  if (!t || !t.closest || !t.closest('.ctx-item')) return;
  ctxMark(null);
}

/* ================= modal ================= */
var modalSubmit = null;
function openForm(opt){
  var body = $('#modalBody');
  body.innerHTML = (opt.head || '') + opt.fields.map(function(f){
    if (f.type === 'select') {
      var opts = (f.options || []).map(function(o){
        return `<option value='${esc(o.value)}'${o.value === f.value ? ' selected' : ''}>${esc(o.label)}</option>`;
      }).join('');
      return `<label class='field'><span>${esc(f.label)}</span><select data-k='${esc(f.key)}'>${opts}</select></label>`;
    }
    return `<label class='field'><span>${esc(f.label)}</span><input data-k='${esc(f.key)}' type='text' value='${esc(f.value || '')}' placeholder='${esc(f.placeholder || '')}' autocomplete='off'></label>`;
  }).join('');
  $('#modalTitle').textContent = opt.title;
  $('#modalOk').textContent = opt.okText || '保存';
  modalSubmit = function(){
    var data = {};
    $$('[data-k]', body).forEach(function(el){ data[el.getAttribute('data-k')] = el.value.trim(); });
    return opt.onSubmit(data);
  };
  $('#modal').classList.add('show');
  if (typeof opt.onReady === 'function') { try { opt.onReady(body); } catch (e) {} }
  var first = $('input,select', body);
  if (first) setTimeout(function(){ first.focus(); }, 80);
}
function confirmBox(title, msg, onOk, okText){
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = `<p class='confirm-msg'>${esc(msg)}</p>`;
  var ok = $('#modalOk');
  ok.textContent = okText || '确定';
  ok.classList.toggle('danger', !!okText);
  modalSubmit = function(){ onOk(); };
  $('#modal').classList.add('show');
}
function closeModal(){
  $('#modal').classList.remove('show');
  modalSubmit = null;
  $('#modalOk').classList.remove('danger');
}

/* ================= link / cat actions ================= */
function normUrl(u){
  u = String(u || '').trim();
  if (!u) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) {
    if (/^[a-z]+:/i.test(u)) return '';
    u = 'https://' + u;
  }
  try {
    var x = new URL(u);
    return /^https?:$/.test(x.protocol) ? x.href : '';
  } catch (e) { return ''; }
}
function openLinkForm(id){
  var item = id ? state.links.filter(function(l){ return l.id === id; })[0] : null;
  var defCat = activeCat === 'all' ? (state.cats[0] ? state.cats[0].id : '') : activeCat;
  openForm({
    title: item ? '编辑磁贴' : '添加磁贴',
    okText: item ? '保存' : '添加',
    fields: [
      { key: 'title', label: '名称', value: item ? item.title : '', placeholder: '例如：哔哩哔哩' },
      { key: 'url', label: '网址', value: item ? item.url : '', placeholder: '例如：bilibili.com' },
      { key: 'cat', label: '分类', type: 'select', value: item ? item.cat : defCat, options: state.cats.map(function(c){ return { value: c.id, label: c.name }; }) }
    ],
    onSubmit: function(d){
      var url = normUrl(d.url);
      if (!d.title) { toast('请填写名称'); return false; }
      if (!url) { toast('请填写有效网址'); return false; }
      if (item) {
        item.title = d.title; item.url = url; item.cat = d.cat || item.cat;
        toast('磁贴已更新');
      } else {
        var nl = { id: uid(), title: d.title, url: url, cat: d.cat || defCat };
        /* 正在看某一批收纳时手动新增：沿用该批次标识，否则新磁贴会立刻掉进「早前收纳」，用户会觉得没加上 */
        var bc = (activeBatch && activeBatch !== LEGACY_BATCH) ? batchCat() : null;
        if (bc && nl.cat === bc.id) nl.b = activeBatch;
        state.links.push(nl);
        toast('磁贴已添加');
      }
      save(); render();
    }
  });
}
function deleteLink(id){
  var i = state.links.findIndex(function(l){ return l.id === id; });
  if (i < 0) return;
  var removed = state.links.splice(i, 1)[0];
  save(); render();
  toast('已删除「' + removed.title + '」', '撤销', function(){
    state.links.splice(i, 0, removed);
    save(); render();
  });
}
function openTileMenu(id, pos){
  var l = state.links.filter(function(x){ return x.id === id; })[0];
  if (!l) return;
  if (isFolder(l)) {
    var n = folderItemCount(l);
    openMenu([
      { label: '打开文件夹', key: 'fopen' },
      { label: '重命名文件夹', key: 'frename' },
      { label: '移动到分类…', key: 'move' },
      { label: '整理本分类布局', key: 'pack' },
      { label: '解散文件夹（还原为磁贴）', key: 'fdissolve' },
      { label: '删除文件夹（含 ' + n + ' 个条目）', key: 'del', danger: true }
    ], pos);
    ctxHandler = function(key){
      if (key === 'fopen') openFolder(id);
      if (key === 'frename') renameFolderForm(id);
      if (key === 'move') openMoveMenu(l);
      if (key === 'pack' && window.Binix && window.Binix.freelayout) window.Binix.freelayout.packCategory();
      if (key === 'fdissolve') {
        confirmBox('解散文件夹', '「' + l.title + '」中的 ' + n + ' 个条目将还原为独立磁贴，文件夹本身删除。', function(){ dissolveFolder(id); }, '解散');
      }
      if (key === 'del') {
        confirmBox('删除文件夹', '「' + l.title + '」及其中的 ' + n + ' 个条目将一起删除。', function(){ deleteLink(id); }, '删除');
      }
    };
    return;
  }
  openMenu([
    { label: '打开链接', key: 'open' },
    { label: '编辑磁贴', key: 'edit' },
    { label: '复制磁贴', key: 'dup' },
    { label: '复制网址', key: 'copy' },
    { label: '刷新图标', key: 'refresh-ico' },
    { label: '移动到分类…', key: 'move' },
    { label: '整理本分类布局', key: 'pack' },
    { label: '删除', key: 'del', danger: true }
  ], pos);
  ctxHandler = function(key){
    if (key === 'open') window.open(l.url, '_blank', 'noopener');
    if (key === 'edit') openLinkForm(id);
    if (key === 'dup') duplicateLink(id);
    if (key === 'copy') copyText(l.url);
    if (key === 'refresh-ico') refreshIcon(l);
    if (key === 'move') openMoveMenu(l);
    if (key === 'pack' && window.Binix && window.Binix.freelayout) window.Binix.freelayout.packCategory();
    if (key === 'del') deleteLink(id);
  };
}
/* ================= 复制磁贴 =================
 * 副本 = 源磁贴的完整深拷贝（标题 / 网址 / 图标字段 / 跨度尺寸 / 所属分类），只换 id 与标题。
 * 标题后缀规则：源标题去掉已有的「副本N」尾巴作为基底，取当前库里最小未占用的序号，
 *   依次得到「xxx 副本」「xxx 副本2」「xxx 副本3」……
 * 位置：交给 freelayout.placeCopyNear 在当前视图的坐标体系里找最近的空位（不与源磁贴或其它磁贴重叠）。
 * 图标：直接复用 icons.js 的本地缓存（DataURL 按 host 缓存），复制过程只做缓存回填，
 *   不发起任何图标源请求（渲染走 syncIcons 通道）。
 */
function isDigits(s){
  if (!s) return false;
  for (var i = 0; i < s.length; i++) { if (s.charAt(i) < '0' || s.charAt(i) > '9') return false; }
  return true;
}
function stripCopySuffix(t){
  var s = String(t == null ? '' : t).trim();
  var m = s.lastIndexOf(' 副本');
  if (m > 0) {
    var tail = s.slice(m + 3);
    if (tail === '' || isDigits(tail)) s = s.slice(0, m);
  }
  return s;
}
function copySuffixTitle(title){
  var raw = String(title == null ? '' : title).trim();
  var base = stripCopySuffix(raw);
  if (!base) base = raw || '未命名';
  var head = base + ' 副本', used = {};
  state.links.forEach(function(l){
    var t = String(l.title == null ? '' : l.title).trim();
    if (t.indexOf(head) !== 0) return;
    var rest = t.slice(head.length);
    if (rest === '') used[1] = 1;
    else if (isDigits(rest)) used[parseInt(rest, 10)] = 1;
  });
  var n = 1;
  while (used[n]) n++;
  return (n === 1 ? head : head + n).slice(0, 60);
}
function duplicateLink(id){
  var src = state.links.filter(function(l){ return l.id === id; })[0];
  if (!src) return null;
  /* 先把「当前页」的坐标/尺寸落进视图记录，副本才能以源磁贴的真实落位为基准找空位 */
  if (window.Binix && window.Binix.freelayout && window.Binix.freelayout.flush) {
    try { window.Binix.freelayout.flush(); } catch (e) {}
  }
  var cp = JSON.parse(JSON.stringify(src));
  cp.id = uid();
  cp.title = copySuffixTitle(src.title);
  var placement = null;
  state.links.push(cp);
  if (window.Binix && window.Binix.freelayout && window.Binix.freelayout.placeCopyNear) {
    try { placement = window.Binix.freelayout.placeCopyNear(cp, src); } catch (e) { placement = null; }
  }
  save();
  renderCats();
  /* 只重建网格 + 本地缓存回填图标：不重播入场动画，也不触发图标网络补抓 */
  renderGrid({ animate: false, syncIcons: true });
  toast('已复制「' + src.title + '」→「' + cp.title + '」');
  return { id: cp.id, title: cp.title, url: cp.url, cat: cp.cat, placement: placement };
}
function copyText(t){
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(t).then(function(){ toast('网址已复制'); }, function(){ toast('复制失败'); });
  } else { toast('当前环境不支持复制'); }
}
function openMoveMenu(l){
  var items = state.cats.map(function(c){
    return { label: c.name, key: 'c:' + c.id, active: c.id === l.cat };
  });
  items.push({ label: '新建分类…', key: 'new' });
  openMenu(items, { el: null, x: window.innerWidth / 2 - 90, y: 120 });
  ctxHandler = function(key){
    if (key === 'new') { addCatForm(function(cat){ l.cat = cat.id; save(); render(); toast('已移动到「' + cat.name + '」'); }); return; }
    if (key.indexOf('c:') === 0) {
      l.cat = key.slice(2); save(); render();
      var c = state.cats.filter(function(x){ return x.id === l.cat; })[0];
      toast('已移动到「' + (c ? c.name : '') + '」');
    }
  };
}
function addCatForm(after){
  openForm({
    title: '新建分类',
    okText: '创建',
    fields: [{ key: 'name', label: '分类名称', placeholder: '例如：工作 / 学习' }],
    onSubmit: function(d){
      if (!d.name) { toast('请输入分类名称'); return false; }
      var cat = { id: uid(), name: d.name.slice(0, 24) };
      state.cats.push(cat);
      if (!after) activeCat = cat.id;
      save(); render();
      if (after) after(cat);
      toast('分类已创建');
    }
  });
}
function renameCatForm(id){
  var c = state.cats.filter(function(x){ return x.id === id; })[0];
  if (!c) return;
  openForm({
    title: '重命名分类',
    okText: '保存',
    fields: [{ key: 'name', label: '分类名称', value: c.name }],
    onSubmit: function(d){
      if (!d.name) { toast('请输入分类名称'); return false; }
      c.name = d.name.slice(0, 24);
      save(); render(); toast('分类已重命名');
    }
  });
}
/* V1.3.5：把「真正执行删除」的部分抽成 deleteCatNow，供拖拽删除（js/v135.js）直接调用，
 * 供右键菜单复用的 deleteCat 仍保留二次确认，行为与文案不变。 */
function deleteCatNow(id){
  var c = state.cats.filter(function(x){ return x.id === id; })[0];
  if (!c) return false;
  state.cats = state.cats.filter(function(x){ return x.id !== id; });
  if (!state.cats.length) state.cats.push({ id: uid(), name: '未分类' });
  var target = state.cats[0].id;
  state.links.forEach(function(l){ if (l.cat === id) l.cat = target; });
  if (activeCat === id) activeCat = 'all';
  save();
  /* 视图随分类一起删除：避免残留的分类页布局继续占用存储 */
  if (state.views && state.views[id]) delete state.views[id];
  render();
  return true;
}
function deleteCat(id){
  var c = state.cats.filter(function(x){ return x.id === id; })[0];
  if (!c) return;
  var n = state.links.filter(function(l){ return l.cat === id; }).length;
  confirmBox('删除分类', '确定删除分类「' + c.name + '」吗？' + (n ? '其中 ' + n + ' 个磁贴会移动到第一个分类。' : '该分类没有磁贴。'), function(){
    if (deleteCatNow(id)) toast('分类已删除');
  }, '删除');
}
function openCatMenu(id, pos){
  openMenu([
    { label: '重命名', key: 'rename' },
    { label: '新建分类', key: 'add' },
    { label: '删除分类', key: 'del', danger: true }
  ], pos);
  ctxHandler = function(key){
    if (key === 'rename') renameCatForm(id);
    if (key === 'add') addCatForm();
    if (key === 'del') deleteCat(id);
  };
}

/* ================= 文件夹：合并 / 展开 / 拖出还原 / 重命名 / 解散 =================
 * 数据结构：文件夹本身仍是一个 state.links 条目（占一个位置、沿用 width/height/x/y 等排版字段），
 *   额外带 folder:true 与 items:[{id,title,url}]。条目不是 state.links 成员，因此不出现在
 *   分类计数、排序与独立排版里，只在浮层中展示；拖出时才重新生成为普通磁贴。
 * 兼容：文件夹作为单个磁贴参与「按视图存坐标」「Ctrl 缩放推挤」「自由排版绝对定位」
 *   「入场动画」「右键菜单」「导入导出」，无需任何特殊分支——因为它就是一个磁贴。 */
var folderOpenId = null;   /* 当前展开的文件夹 id */
var mergeTargetId = null;  /* 原生拖拽时命中的合并落点（磁贴 id） */

function catNameOf(cid){
  var c = state.cats.filter(function(x){ return x.id === cid; })[0];
  return c ? c.name : '未分类';
}
function folderItemHTML(fid, it, idx){
  var host = hostOf(it.url);
  var c = colorOf(host || it.title);
  var letter = esc((String(it.title || host || '?').trim().charAt(0) || '?').toUpperCase());
  var icoAttr = (state.favicon && host) ? " data-h='" + esc(host) + "'" : '';
  return `<a class='folder-item' href='${esc(it.url)}' draggable='true'
      data-fid='${esc(fid)}' data-iid='${esc(it.id)}' data-idx='${idx}'
      title='${esc(it.title)}  ·  ${esc(it.url)}  ·  ${NEWWIN_TIP}' style='--c1:${c[0]};--c2:${c[1]}'>
      <span class='tile-ico'${icoAttr}><b>${letter}</b></span>
      <span class='folder-item-name'>${esc(it.title)}</span>
      <span class='folder-item-host'>${esc(host)}</span>
      <span class='folder-item-pull' title='拖出到页面可还原为磁贴'><svg class='ic'><use href='#i-download'></use></svg></span>
    </a>`;
}
function renderFolder(){
  var f = folderOpenId ? linkOf(folderOpenId) : null;
  if (!isFolder(f)) { closeFolder(); return; }
  $('#folderTitle').textContent = f.title || '文件夹';
  $('#folderSub').textContent = f.items.length + ' 个条目 · 所属分类：' + catNameOf(f.cat);
  $('#folderItems').innerHTML = f.items.map(function(it, i){ return folderItemHTML(f.id, it, i); }).join('');
  try {
    $$('.folder-item .tile-ico', $('#folderItems')).forEach(function(el){ icoApplyTile(el); });
  } catch (e) {}
}
function openFolder(id){
  var f = linkOf(id);
  if (!isFolder(f)) return;
  folderOpenId = id;
  renderFolder();
  $('#folderView').classList.add('show');
}
function closeFolder(){
  folderOpenId = null;
  var v = $('#folderView');
  if (v) v.classList.remove('show');
}
/* 把 srcId 拖到 targetId 上：合并成一个文件夹
 * - 落点已是文件夹 → 直接并入
 * - 落点是普通磁贴 → 新建文件夹（落点磁贴在前，被拖磁贴在后），并继承落点的排版记录 */
function mergeTiles(srcId, targetId){
  if (!srcId || !targetId || srcId === targetId) return false;
  var a = linkOf(srcId), b = linkOf(targetId);
  if (!a || !b) return false;
  var fl = (window.Binix && window.Binix.freelayout) ? window.Binix.freelayout : null;
  var srcItems = isFolder(a) ? a.items.slice() : [{ id: uid(), title: a.title, url: a.url }];
  if (isFolder(b)) {
    b.items = b.items.concat(srcItems);
    var ai = state.links.indexOf(a);
    if (ai >= 0) state.links.splice(ai, 1);
    if (fl && fl.dropViewRecords) fl.dropViewRecords(a.id);
    save(); renderGridQuiet(); renderCats();
    toast('已并入「' + b.title + '」，共 ' + b.items.length + ' 个条目');
    if (folderOpenId === b.id) renderFolder();
    return true;
  }
  var folder = {
    id: uid(),
    title: '文件夹',
    cat: b.cat,
    folder: true,
    items: [{ id: uid(), title: b.title, url: b.url }].concat(srcItems),
    width: b.width, height: b.height,
    freeLayoutWidth: b.freeLayoutWidth, freeLayoutHeight: b.freeLayoutHeight,
    autoLayoutWidth: b.autoLayoutWidth, autoLayoutHeight: b.autoLayoutHeight,
    x: b.x, y: b.y, freeLayoutPlaced: b.freeLayoutPlaced
  };
  var bi = state.links.indexOf(b);
  state.links.splice(bi, 1, folder);
  var ai2 = state.links.indexOf(a);
  if (ai2 >= 0) state.links.splice(ai2, 1);
  if (fl && fl.moveViewRecords) {
    fl.moveViewRecords(b.id, folder.id);   /* 落点磁贴在各视图的坐标/尺寸 → 新文件夹 */
    fl.dropViewRecords(a.id);
  }
  save(); render();   /* 新建文件夹属于结构变化，重播入场动画 */
  toast('已合并为文件夹（' + folder.items.length + ' 个条目），点击可展开');
  return true;
}
/* 解散：文件夹内的条目全部还原为普通磁贴，保持相对顺序 */
function dissolveFolder(id, silent){
  var f = linkOf(id);
  if (!isFolder(f)) return false;
  var items = f.items.slice();
  var fi = state.links.indexOf(f);
  if (fi < 0) return false;
  state.links.splice(fi, 1);
  var born = items.map(function(it){
    return { id: uid(), title: it.title, url: it.url, cat: f.cat };
  });
  state.links.splice.apply(state.links, [fi, 0].concat(born));
  var fl = (window.Binix && window.Binix.freelayout) ? window.Binix.freelayout : null;
  if (fl && fl.dropViewRecords) fl.dropViewRecords(f.id);
  if (folderOpenId === id) closeFolder();
  save(); render();
  if (!silent) toast('已解散文件夹，' + items.length + ' 个条目已还原为磁贴');
  return true;
}
/* 单条目拖出：还原成普通磁贴，插在文件夹原来的位置之后；文件夹空了自动解散 */
function detachFolderItem(fid, iid){
  var f = linkOf(fid);
  if (!isFolder(f)) return false;
  var idx = -1;
  f.items.forEach(function(it, i){ if (it.id === iid) idx = i; });
  if (idx < 0) return false;
  var it = f.items.splice(idx, 1)[0];
  var fl = (window.Binix && window.Binix.freelayout) ? window.Binix.freelayout : null;
  var fi = state.links.indexOf(f);
  if (!f.items.length) {
    state.links.splice(fi, 1, { id: uid(), title: it.title, url: it.url, cat: f.cat });
    if (fl && fl.dropViewRecords) fl.dropViewRecords(f.id);
    folderOpenId = null;
  } else {
    state.links.splice(fi + 1, 0, { id: uid(), title: it.title, url: it.url, cat: f.cat });
  }
  save(); render();
  toast('已把「' + it.title + '」拖出还原为磁贴');
  return true;
}
function renameFolderForm(id){
  var f = linkOf(id);
  if (!isFolder(f)) return;
  openForm({
    title: '重命名文件夹',
    okText: '保存',
    fields: [{ key: 'name', label: '文件夹名称', value: f.title, placeholder: '例如：工作常用' }],
    onSubmit: function(d){
      var name = String(d.name || '').trim();
      if (!name) { toast('名称不能为空'); return false; }
      f.title = name.slice(0, 40);
      save(); render();
      if (folderOpenId === id) renderFolder();
      toast('文件夹已重命名为「' + f.title + '」');
    }
  });
}
/* 磁贴拖到侧栏分类上：移入该分类，分类计数与「全部」页同步 */
function moveLinkToCat(id, catId){
  var l = linkOf(id);
  if (!l || !catId || catId === 'all') return false;
  var c = state.cats.filter(function(x){ return x.id === catId; })[0];
  if (!c) return false;
  if (l.cat === catId) { toast('「' + l.title + '」已经在「' + c.name + '」分类中了'); return false; }
  var from = catNameOf(l.cat);
  l.cat = catId;
  save(); render();
  toast('已把「' + l.title + '」从「' + from + '」移动到「' + c.name + '」');
  return true;
}
/* 侧栏分类拖拽排序：「全部」固定首位，既不参与拖动也不作落点 */
function reorderCats(srcId, targetId, after){
  if (!srcId || !targetId || srcId === targetId) return false;
  if (srcId === 'all' || targetId === 'all') return false;
  var from = -1;
  state.cats.forEach(function(c, i){ if (c.id === srcId) from = i; });
  if (from < 0) return false;
  var moved = state.cats.splice(from, 1)[0];
  var to = -1;
  state.cats.forEach(function(c, i){ if (c.id === targetId) to = i; });
  if (to < 0) to = state.cats.length - 1;
  state.cats.splice(after ? to + 1 : to, 0, moved);
  save();
  renderCats();
  toast('分类顺序已调整');
  return true;
}

/* ---------- 拖拽落点探测（自由排版下由 freelayout.startMove 调用；原生拖拽在 dragover 中复用） ---------- */
function clearDropHints(){
  $$('.cat.drop-hover,.cat.drop-pos-before,.cat.drop-pos-after').forEach(function(el){
    el.classList.remove('drop-hover', 'drop-pos-before', 'drop-pos-after');
  });
  $$('.tile.merge-hover').forEach(function(el){ el.classList.remove('merge-hover'); });
}
function applyDropHints(probe){
  $$('.cat.drop-hover').forEach(function(el){
    if (!probe || !probe.cat || el.getAttribute('data-cat') !== probe.cat) el.classList.remove('drop-hover');
  });
  if (probe && probe.cat) {
    var c = $('.cat[data-cat="' + probe.cat + '"]');
    if (c) c.classList.add('drop-hover');
  }
  $$('.tile.merge-hover').forEach(function(el){
    if (!probe || !probe.tile || el.getAttribute('data-id') !== probe.tile) el.classList.remove('merge-hover');
  });
  if (probe && probe.tile) {
    var t = findTile(probe.tile);
    if (t) t.classList.add('merge-hover');
  }
}
/* 返回 { cat: 分类id|null, tile: 可合并磁贴id|null }
 * cat  —— 指针落在侧栏某个分类项上（「全部」不作落点）
 * tile —— 被拖磁贴与另一块磁贴中心接近（中心重合）或重叠面积占比明显时命中 */
function snapshotTileRects(selfId){
  /* 拖动开始时抓一次矩形快照：拖动期间（自由排版下）其它磁贴不会移动，整场复用即可，
     避免每帧全量 querySelectorAll + getBoundingClientRect 造成的强制同步布局 */
  var list = [];
  $$('.tile', $('#grid')).forEach(function(t){
    var id = t.getAttribute('data-id');
    if (id === selfId) return;
    var r = t.getBoundingClientRect();
    list.push({ id: id, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } });
  });
  return list;
}
function dropProbe(x, y, selfId, cache){
  var out = { cat: null, tile: null };
  var el = document.elementFromPoint ? document.elementFromPoint(x, y) : null;
  var catEl = (el && el.closest) ? el.closest('.cat') : null;
  if (catEl) {
    var cid = catEl.getAttribute('data-cat');
    if (cid && cid !== 'all') out.cat = cid;
  }
  /* 自身矩形：优先用调用方按「起始矩形 + 累计位移」算好的（0 次 DOM 查询），否则回落到实时读取 */
  var r = (cache && cache.self) ? cache.self : null;
  if (!r) {
    var st = selfId ? findTile(selfId) : null;
    if (!st) return out;
    r = st.getBoundingClientRect();
  }
  if (!r.width || !r.height) return out;
  var list = (cache && cache.list) ? cache.list : null;
  if (!list) {
    list = [];
    $$('.tile', $('#grid')).forEach(function(t){
      if (t.getAttribute('data-id') === selfId) return;
      var o = t.getBoundingClientRect();
      list.push({ id: t.getAttribute('data-id'), rect: { left: o.left, top: o.top, right: o.right, bottom: o.bottom, width: o.width, height: o.height } });
    });
  }
  var best = null, bestScore = 0;
  list.forEach(function(entry){
    var o = entry && entry.rect;
    if (!o || !o.width || !o.height) return;
    var ow = Math.min(r.right, o.right) - Math.max(r.left, o.left);
    var oh = Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top);
    if (ow <= 0 || oh <= 0) return;
    var score = (ow * oh) / Math.min(r.width * r.height, o.width * o.height);
    var cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    var ox = (o.left + o.right) / 2, oy = (o.top + o.bottom) / 2;
    var centered = Math.abs(cx - ox) < Math.min(r.width, o.width) * 0.34 &&
                   Math.abs(cy - oy) < Math.min(r.height, o.height) * 0.34;
    if (!centered && score < 0.55) return;   /* 轻微擦边不算命中 */
    if (score > bestScore) { bestScore = score; best = entry.id; }
  });
  if (best) out.tile = best;
  return out;
}

/* ================= drag & drop ================= */
var dragId = null;
var dragKind = null;    /* 'link'（磁贴排序/合并） | 'cat'（分类排序） | 'folder-item'（从文件夹拖出） */
var catDragId = null;   /* 正在拖拽的分类 id */
function findTile(id){
  return $$('.tile', $('#grid')).filter(function(t){ return t.getAttribute('data-id') === id; })[0];
}
function setMergeTarget(id){
  id = id || null;
  if (mergeTargetId === id) return;
  if (mergeTargetId) { var old = findTile(mergeTargetId); if (old) old.classList.remove('merge-hover'); }
  mergeTargetId = id;
  if (mergeTargetId) { var t = findTile(mergeTargetId); if (t) t.classList.add('merge-hover'); }
}
function onDragStart(e){
  var tile = e.target.closest ? e.target.closest('.tile') : null;
  if (!tile) return;
  /* 磁贴内部的输入框 / 按钮 / 可编辑区：不进入原生拖拽，保证文字选择与点击可用。
     注意：磁贴本体就是 <a class='tile'>，排除选择器里不能含 a，否则 closest('a') 会命中磁贴自身，
     使 tile.contains(act) 恒真，原生拖拽排序被整体阻断（拖动功能丢失的根因）。 */
  var act = e.target.closest ? e.target.closest("input,textarea,select,button,[contenteditable='true']") : null;
  if (act && act !== tile && tile.contains(act)) { e.preventDefault(); return; }
  /* 多选模式：拖拽排序与拖拽合并一律禁用，避免与勾选点击冲突 */
  if (window.Binix && window.Binix.batch && window.Binix.batch.isActive()) { e.preventDefault(); return; }
  /* 自由排版模式下由 free 拖动接管；按住 Ctrl 时由尺寸调整接管，均不进入原生拖拽 */
  if (state.freeLayout || e.ctrlKey || e.metaKey) { e.preventDefault(); return; }
  dragId = tile.getAttribute('data-id');
  dragKind = 'link';
  tile.classList.add('dragging');
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragId); } catch (err) {}
  }
}
function onDragOver(e){
  if (state.freeLayout) return;   /* 自由排版模式不做跨位重排 */
  if (!dragId) return;
  e.preventDefault();
  var grid = $('#grid');
  var cur = findTile(dragId);
  if (!cur) return;
  var over = e.target.closest ? e.target.closest('.tile') : null;
  /* 拖拽源自身会跟随光标并抢占命中测试（dragover 的 target 恒为被拖磁贴），
     此时用坐标穿透查找指针下方真正的磁贴，保证落点判定与合并提示可生效 */
  if (over && over.getAttribute('data-id') === dragId) {
    over = null;
    var stack = document.elementsFromPoint ? document.elementsFromPoint(e.clientX, e.clientY) : [];
    for (var si = 0; si < stack.length; si++) {
      var cand = stack[si].closest ? stack[si].closest('.tile') : null;
      if (cand && cand.getAttribute('data-id') !== dragId) { over = cand; break; }
    }
  }
  if (over && over.getAttribute('data-id') === dragId) { setMergeTarget(null); return; }
  /* 合并命中：指针落在另一块磁贴中心区（中心重合）时提示松手合并，此时不做插入重排以免抖动 */
  var mergeId = null;
  if (over) {
    var b = over.getBoundingClientRect();
    var dxr = Math.abs(e.clientX - (b.left + b.width / 2)) / (b.width / 2 || 1);
    var dyr = Math.abs(e.clientY - (b.top + b.height / 2)) / (b.height / 2 || 1);
    if (dxr < 0.55 && dyr < 0.55) mergeId = over.getAttribute('data-id');
  }
  setMergeTarget(mergeId);
  if (mergeId) return;
  var after = null;
  if (over) {
    var r = over.getBoundingClientRect();
    after = e.clientX > r.left + r.width / 2 ? over.nextSibling : over;
  }
  if (after === cur) return;
  if (after) grid.insertBefore(cur, after); else grid.appendChild(cur);
}
function onDragEnd(e){
  var tile = e.target.closest ? e.target.closest('.tile') : null;
  if (tile) tile.classList.remove('dragging');
  var mid = mergeTargetId;
  setMergeTarget(null);
  var kind = dragKind;
  if (!dragId) return;
  var src = dragId;
  dragId = null;
  dragKind = null;
  if (kind === 'link' && mid && mid !== src) { mergeTiles(src, mid); return; }
  persistOrder();
}
function persistOrder(){
  var ids = $$('.tile', $('#grid')).map(function(t){ return t.getAttribute('data-id'); });
  if (!ids.length) return;
  if (activeCat === 'all') {
    var map = {};
    state.links.forEach(function(l){ map[l.id] = l; });
    var next = [];
    ids.forEach(function(id){ if (map[id]) { next.push(map[id]); delete map[id]; } });
    state.links.forEach(function(l){ if (map[l.id]) next.push(l); });
    state.links = next;
  } else {
    /* 批次视图下只在本批次占用的槽位内重排：否则整分类的槽位多于可见磁贴，
       行数错位会把批次外的磁贴挤到别的相对位置上（表现为「看这一批，别的批次顺序却变了」） */
    var inScope = function(l){ return l.cat === activeCat && (!activeBatch || batchIdOf(l) === activeBatch); };
    var slot = [];
    state.links.forEach(function(l, i){ if (inScope(l)) slot.push(i); });
    var mine = {};
    state.links.forEach(function(l){ if (inScope(l)) mine[l.id] = l; });
    var ordered = ids.map(function(id){ return mine[id]; }).filter(Boolean);
    var copy = state.links.slice();
    slot.forEach(function(gi, k){ if (ordered[k]) copy[gi] = ordered[k]; });
    state.links = copy;
  }
  save();
}

/* ---- 命名空间登记（便于调试与外部扩展） ---- */
window.Binix = window.Binix || {};
window.Binix.tiles = { render: render, renderGrid: renderGrid, renderGridQuiet: renderGridQuiet, staggerEnter: staggerEnter,
  enterInfo: function(){ return lastEnterInfo; },
  /* 分类切换转场 */
  renderGridSwap: renderGridSwap, swapInfo: function(){ return lastSwapInfo; },
  swapClear: swapClear, swapTiming: function(){ return { out: SW_OUT_MS, in: SW_IN_MS, base: SW_BASE_MS, step: SW_STEP_MS, row: SW_ROW_MS, maxDelay: SW_DELAY_MAX, total: SW_TOTAL_MS }; },
  renderCats: renderCats, tileHTML: tileHTML, colorOf: colorOf, hostOf: hostOf, openForm: openForm, confirmBox: confirmBox, closeModal: closeModal, openMenu: openMenu, closeMenu: closeMenu,
  /* 超长标题滚动播放（跑马灯）：测量一次 → 溢出才复制文本并加动画 */
  applyMarqueeTitles: applyMarqueeTitles, mqInfo: function(){ return lastMqInfo; },
  mqTiming: function(){ return { speed: MQ_SPEED, gap: MQ_GAP, minMs: MQ_MIN_MS, maxMs: MQ_MAX_MS }; },
  /* 文件夹与三组拖拽交互 */
  isFolder: isFolder, folderItemCount: folderItemCount, findTile: findTile,
  /* 复制磁贴：右键菜单项 + 供外部/验收直接调用 */
  duplicateLink: duplicateLink, copySuffixTitle: copySuffixTitle, stripCopySuffix: stripCopySuffix,
  openFolder: openFolder, closeFolder: closeFolder, renderFolder: renderFolder,
  folderOpenId: function(){ return folderOpenId; },
  mergeTiles: mergeTiles, dissolveFolder: dissolveFolder, detachFolderItem: detachFolderItem,
  renameFolderForm: renameFolderForm, moveLinkToCat: moveLinkToCat, reorderCats: reorderCats,
  dropProbe: dropProbe, snapshotTileRects: snapshotTileRects, applyDropHints: applyDropHints, clearDropHints: clearDropHints,
  dragKind: function(){ return dragKind; }, setDragKind: function(k){ dragKind = k; },
  catDragId: function(){ return catDragId; }, setCatDragId: function(v){ catDragId = v; },
  /* 「临时收纳」批次视图（V1.0.9）：读批次索引 / 读写当前批次 / 展开收起侧栏子项 */
  activeBatchKey: function(){ return activeBatch; }, setActiveBatch: setActiveBatch,
  batchesOfCat: batchesOfCat, batchInfo: function(){ return lastBatchIndex; },
  batchIdOf: batchIdOf, batchLabelOf: batchLabel, batchNameOf: batchShortName, batchTimeOf: batchTimeText,
  batchCat: batchCat, toggleCatSubs: toggleCatSubs, catOpenState: function(id){ return catOpen[id] === true; } };

