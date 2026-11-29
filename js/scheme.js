/* BinixOvO Tab · js/scheme.js —— 职责：方案导入导出：JSON 备份、与 BinixOvO Tab Pro 方案互通、内置预设包导入
 * 依赖：core.js, storage.js, preset-data.js, tiles.js ｜ 暴露：window.Binix.scheme */

/* ================= data import / export ================= */
/* 9×9 网格跨度归一化（与 Pro 一致：最小 1 格、最大 9 格） */
function spanOf(v){
  var n = parseInt(v, 10);
  if (!isFinite(n) || n <= 0) return 1;
  return Math.max(1, Math.min(9, n));
}
function exportData(){
  /* 导出前先把「当前页面」这套坐标/尺寸写回它自己的视图记录，保证导出的平铺字段与画面一致 */
  try {
    var fl = window.Binix && window.Binix.freelayout;
    if (fl) { fl.loadView(fl.currentView()); fl.storeView(fl.currentView()); }
  } catch (e) {}
  var byName = {}, order = [];
  state.cats.forEach(function(c){
    if (!byName[c.name]) { byName[c.name] = []; order.push(c.name); }
  });
  /* 自由排版下按视觉顺序（先 y 后 x）导出，保证导出的方案与当前画面一致 */
  var srcLinks = state.links.slice();
  if (state.freeLayout) {
    srcLinks.sort(function(a, b){
      return ((Number(a.y) || 0) - (Number(b.y) || 0)) || ((Number(a.x) || 0) - (Number(b.x) || 0));
    });
  }
  srcLinks.forEach(function(l){
    var cn = '未分类';
    for (var i = 0; i < state.cats.length; i++) { if (state.cats[i].id === l.cat) { cn = state.cats[i].name; break; } }
    if (!byName[cn]) { byName[cn] = []; order.push(cn); }
    /* 与 Pro 互通：磁贴带 width/height（9×9 网格跨度），自由排版下附加 x/y 坐标 */
    var item = { name: l.title, url: l.url, width: spanOf(l.width), height: spanOf(l.height) };
    /* 文件夹：额外导出 folder 标记与内部条目；url 用首个条目网址兜底，
       这样即使导入端是不认识 folder 字段的旧版本，也只会退化成一条普通磁贴而不会报错 */
    if (l.folder === true && Array.isArray(l.items)) {
      item.folder = true;
      item.url = (l.items[0] && l.items[0].url) || '';
      item.items = l.items.map(function(it){ return { title: it.title, url: it.url }; });
    }
    if (state.freeLayout) { item.x = Math.max(0, Math.round(l.x || 0)); item.y = Math.max(0, Math.round(l.y || 0)); }
    byName[cn].push(item);
  });
  var data = {
    app: 'BinixOvO_Tab',
    version: '1.5',
    exportedAt: new Date().toISOString(),
    data: byName,
    categoryOrder: order,
    /* 按视图存坐标：「全部」页与每个分类页各一套独立的磁贴位置/尺寸（键为分类名或 all，内层键为网址） */
    views: (window.Binix && window.Binix.freelayout) ? window.Binix.freelayout.exportViews() : {},
    viewScope: 2,
    freeLayout: !!state.freeLayout,
    tileResizeEnabled: !!state.tileResizeEnabled,
    layout: {
      gridPadding: 8,
      tileSize: state.tile,
      tileRadius: 20,
      tileOpacity: 6,
      searchWidth: 500,
      searchHeight: 52,
      searchRadius: 26,
      searchOpacity: 15,
      searchGlow: '#a5b4fc',
      bgBlur: 10,
      bgMask: Math.round((state.bg && typeof state.bg.scrim === 'number' ? state.bg.scrim : 0.3) * 100),
      clockSize: 120,
      freeLayout: !!state.freeLayout
    },
    theme: state.theme,
    favicon: state.favicon,
    faviconMig: 1,
    search: state.search,
    customEngine: state.customEngine,
    /* 自定义引擎配置：与原版同构（id/name/url/icon/group），导入时逐条校验，缺字段走默认 */
    customEngines: (Object.prototype.toString.call(state.customEngines) === '[object Array]' ? state.customEngines : []).map(function(c){
      return { id: c.id, name: c.name, url: c.url, icon: c.icon || '', group: c.group || 'search' };
    }),
    /* 搜索建议（历史搜索记录 + 联想词）：字段名与原版 Pro 对齐（showSearchSuggestion / suggestionAction），
       别名写入 show_search_suggestion / show_search_history / suggestion_action 语义等价布尔值，
       方便 Pro 侧按 localStorage 键名直接读取；历史词最多 10 条、最新在前 */
    showSearchSuggestion: state.showSearchSuggestion !== false,
    showSearchHistory: state.showSearchHistory !== false,
    suggestionAction: state.suggestionAction === 'fill' ? 'fill' : 'direct',
    searchHistory: (Object.prototype.toString.call(state.searchHistory) === '[object Array]' ? state.searchHistory : []).slice(0, 10),
    /* 背景：显式携带显示方式与自由变换（fit / px / py / zoom / flipX / flipY），
       以及纯色/渐变自由定制结构（color / grad{angle,stops} / customColors），
       旧版本方案没有这些字段时导入侧自动走默认值，不影响原有数据 */
    bg: (function(){
      var s = state.bg || DEF.bg;
      var g = gradOf(s);
      return {
        type: s.type,
        value: s.type === 'gradient' ? gradCssOf(g) : (s.type === 'color' ? bgColorOf(s) : s.value),
        scrim: s.scrim,
        color: bgColorOf(s),
        grad: { angle: g.angle, stops: g.stops.map(function(x){ return { c: x.c, p: x.p }; }) },
        customColors: (Array.isArray(s.customColors) ? s.customColors : []).slice(),
        fit: bgFitOf(s),
        px: bgPxOf(s),
        py: bgPyOf(s),
        zoom: bgZoomOf(s),
        flipX: s.flipX === true,
        flipY: s.flipY === true,
        picked: s.picked === true   /* 方案里的背景即用户显式选择，导入后不应被深色主题压暗 */
      };
    })()
  };
  var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'BinixOvO_Tab_config.json';
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1200);
  toast('配置已导出（兼容 BinixOvO Tab Pro）');
  return data;
}
/* 导入时规整文件夹：给内部条目补 id、剔除空网址条目、丢弃空文件夹
   （旧方案 / 不含 folder 字段的方案不受影响：原样返回） */
function normFolders(list){
  var out = [];
  (list || []).forEach(function(l){
    if (l && l.folder === true && Array.isArray(l.items)) {
      var items = [];
      l.items.forEach(function(it){
        var u = normUrl(pickUrl(it));
        if (!u) return;
        items.push({ id: uid(), title: String(pickTitle(it, u)).slice(0, 60), url: u });
      });
      if (items.length) { l.items = items; out.push(l); }
      return;   /* 空文件夹直接丢弃，避免留下一个打不开的空壳磁贴 */
    }
    if (l) { delete l.folder; delete l.items; out.push(l); }
  });
  return out;
}
function importData(text){
  var d;
  try { d = JSON.parse(text); } catch (e) { toast('JSON 解析失败'); return; }
  if (!d || typeof d !== 'object') { toast('文件格式不正确'); return; }
  var r = null;
  var isPro = !!(d.data || d.categories || d.sites || d.bookmarks) && !Array.isArray(d.links);
  if (isPro) {
    r = proToState(d);
  } else if (Array.isArray(d.links)) {
    var cats = Array.isArray(d.cats) && d.cats.length ? d.cats : [{ id: uid(), name: '未分类' }];
    var fallback = cats[0].id;
    var ids = {};
    cats.forEach(function(c){ if (c && c.id) ids[c.id] = 1; });
    var outC = cats.map(function(c){ return { id: (c && c.id) || uid(), name: String((c && c.name) || '未命名').slice(0, 24) }; });
    var outL = [];
    /* 同样不再按网址去重：方案/预设中的重复网址全部保留为独立磁贴 */
    d.links.forEach(function(l){
      if (!l || typeof l !== 'object') return;
      var url = normUrl(l.url || l.href || l.link);
      var isFol = (l.folder === true && Array.isArray(l.items) && l.items.length > 0);
      if (!url) return;
      var lk = {
        id: uid(),
        title: String(l.title || l.name || hostOf(url) || '未命名').slice(0, 60),
        url: url,
        cat: ids[l.cat] ? l.cat : fallback,
        width: spanOf(l.width || l.freeLayoutWidth),
        height: spanOf(l.height || l.freeLayoutHeight),
        x: Math.max(0, Math.round(l.x || 0)),
        y: Math.max(0, Math.round(l.y || 0))
      };
      if (isFol) { lk.folder = true; lk.items = l.items; }
      outL.push(lk);
    });
    r = { cats: outC, links: outL };
    if (d.tile) state.tile = d.tile;
  }
  if (!r || !r.cats.length || !r.links.length) { toast('文件格式不正确'); return; }
  state.cats = r.cats;
  state.links = normFolders(r.links);
  if (d.layout && typeof d.layout.tileSize === 'number') {
    var ts = Math.round(d.layout.tileSize);
    if (ts >= 48 && ts <= 200) state.tile = ts;
  }
  if (d.theme) state.theme = d.theme;
  if (d.search) state.search = d.search;
  if (d.customEngine) state.customEngine = d.customEngine;
  /* 自定义引擎：新方案带 customEngines 原样还原；旧方案只有一条 customEngine 模板 → 落成一条自定义引擎，
     两者都没有时保持现有列表不动（旧方案导入不报错、不丢引擎）。 */
  if (Object.prototype.toString.call(d.customEngines) === '[object Array]') {
    state.customEngines = d.customEngines.filter(function(c){
      return c && c.id && c.url && String(c.url).indexOf('%s') >= 0;
    }).map(function(c){
      return {
        id: String(c.id),
        name: String(c.name || c.id),
        url: String(c.url),
        icon: c.icon ? String(c.icon) : '',
        group: (c.group === 'ai' || c.group === 'media' || c.group === 'custom') ? c.group : 'search'
      };
    });
  } else if (d.customEngine && String(d.customEngine).indexOf('%s') >= 0) {
    var hasOld = (Object.prototype.toString.call(state.customEngines) === '[object Array]' ? state.customEngines : [])
      .filter(function(c){ return c && c.id === 'custom'; }).length > 0;
    if (!hasOld) {
      var oldList = (Object.prototype.toString.call(state.customEngines) === '[object Array]' ? state.customEngines : []).slice();
      oldList.push({ id: 'custom', name: '自定义引擎', url: String(d.customEngine), icon: '', group: 'search' });
      state.customEngines = oldList;
    }
  }
  /* 搜索建议（历史搜索记录 + 联想词）：新方案带字段则还原；旧方案没有这些字段时一律保持现有设置与历史不动，
     不抛错、不清空本地历史（与原版「导入可选带过搜索建议设置」的宽容策略一致） */
  if (typeof d.showSearchSuggestion === 'boolean') state.showSearchSuggestion = d.showSearchSuggestion;
  else if (d.showSearchSuggestion === 'true' || d.showSearchSuggestion === 'false') state.showSearchSuggestion = (d.showSearchSuggestion === 'true');
  if (typeof d.showSearchHistory === 'boolean') state.showSearchHistory = d.showSearchHistory;
  else if (d.showSearchHistory === 'true' || d.showSearchHistory === 'false') state.showSearchHistory = (d.showSearchHistory === 'true');
  if (d.suggestionAction === 'direct' || d.suggestionAction === 'fill') state.suggestionAction = d.suggestionAction;
  if (Object.prototype.toString.call(d.searchHistory) === '[object Array]') {
    var hisIn = [];
    d.searchHistory.forEach(function(k){
      var hk = String(k == null ? '' : k).trim();
      if (hk && hk.length <= 80 && hisIn.indexOf(hk) < 0 && hisIn.length < 10) hisIn.push(hk);
    });
    state.searchHistory = hisIn;
  }
  /* 背景（含显示方式与自由变换）：以 DEF.bg 为底稿合并，旧方案缺字段自动走默认值，
     type/value/scrim 等历史字段原样保留，不丢原有背景 */
  if (d.bg && typeof d.bg === 'object' && !Array.isArray(d.bg)) {
    var nb = clone(DEF.bg), bk;
    for (bk in d.bg) { if (Object.prototype.hasOwnProperty.call(d.bg, bk)) nb[bk] = d.bg[bk]; }
    nb.fit = bgFitOf(nb);
    nb.px = bgPxOf(nb);
    nb.py = bgPyOf(nb);
    nb.zoom = bgZoomOf(nb);
    nb.flipX = (nb.flipX === true);
    nb.flipY = (nb.flipY === true);
    nb.scrim = (typeof nb.scrim === 'number' && isFinite(nb.scrim)) ? Math.min(0.88, Math.max(0, nb.scrim)) : 0.3;
    if (nb.type !== 'image' && nb.type !== 'video') { nb.fit = 'cover'; nb.px = 0; nb.py = 0; nb.zoom = 1; nb.flipX = false; nb.flipY = false; }
    /* 纯色/渐变新结构：逐步兼容——新方案带 color/grad/customColors 直接用；
       旧方案只有 value 字符串时反解出 color（纯色）或 grad（渐变），保证数据不丢。
       注意：nb 以 DEF.bg 为底稿，color/grad 一定有默认值，因此必须先判断方案里是否真的带了这个键，
       否则旧方案的 value 会被默认值顶掉。 */
    var vStr = String(nb.value == null ? '' : nb.value);
    var hasColor = Object.prototype.hasOwnProperty.call(d.bg, 'color');
    var hasGrad = Object.prototype.hasOwnProperty.call(d.bg, 'grad');
    var cIn = hasColor ? hexNorm(nb.color) : '';
    nb.color = cIn || (colorOk(vStr) ? hexNorm(vStr) : clone(DEF.bg.color));
    nb.grad = gradNorm(hasGrad ? nb.grad : parseGradCss(vStr));
    nb.customColors = (Array.isArray(nb.customColors) ? nb.customColors : [])
      .map(function(x){ return hexNorm(x); })
      .filter(function(x, i, a){ return !!x && a.indexOf(x) === i; })
      .slice(0, 8);
    /* value 统一按当前 type 归一，避免导入后纯色/渐变取值与编辑区不一致 */
    nb.value = nb.type === 'gradient' ? gradCssOf(nb.grad) : (nb.type === 'color' ? nb.color : vStr);
    /* 显式选择标记：新方案带 picked 用它；旧方案只要带了具体颜色/渐变即视为用户选过，
       否则深色主题下导入的亮色背景会被压暗成 #0f0f12，看起来"方案没生效" */
    nb.picked = Object.prototype.hasOwnProperty.call(d.bg, 'picked')
      ? (nb.picked === true)
      : (cIn || hasGrad || (nb.type === 'color' && colorOk(vStr)) ? true : false);
    state.bg = nb;
  }
  /* 自由排版模式：方案带 freeLayout / tileResizeEnabled 时还原，缺省则视为关闭（保持等宽网格） */
  var freeFlag = (d.freeLayout === true) || (r && r.freeLayout === true) || !!(d.layout && d.layout.freeLayout === true);
  state.freeLayout = freeFlag;
  /* 尺寸调整能力与模式解耦：方案未显式关闭即视为可用 */
  state.tileResizeEnabled = (d.tileResizeEnabled === false) ? false : true;
  /* 按视图存坐标：新方案带 views 时按视图分别还原（各页面布局互不覆盖）；
     旧方案 / Pro 方案没有 views，清空视图表后由 normalize() 用平铺的 x/y/宽高做一次性迁移，布局不丢 */
  state.views = {};
  state.viewScope = 0;
  var vCount = 0;
  if (d.views && typeof d.views === 'object' && !Array.isArray(d.views)) {
    try { vCount = window.Binix.freelayout.importViews(d.views) || 0; } catch (e) { vCount = 0; }
  }
  if (vCount > 0) state.viewScope = 2;
  /* 先回到「全部」页再规整：原分类 id 已被新方案替换，若仍停留在旧分类会读到空视图 */
  activeCat = 'all';
  try { window.Binix.freelayout.normalize(); } catch (e) {}
  state.favicon = (typeof d.favicon === 'boolean') ? d.favicon
    : ((r && typeof r.favicon === 'boolean') ? r.favicon : true);
  activeCat = 'all';
  /* 引擎清单归一：内置 18 个 + 导入的自定义引擎；方案里的引擎 id 若已不存在（旧版 'ddg'/'so' 等写法、
     或删掉的自定义引擎）回落到默认引擎，再落盘 */
  try { if (window.Binix && window.Binix.ui && window.Binix.ui.migrateEngines) window.Binix.ui.migrateEngines(); } catch (e) {}
  save(); applyTheme(); applyTileSize(); syncEngineBtn();
  try { applyBg(); } catch (e) {}   /* 图片/视频背景：按导入的 fit/px/py/zoom/flip 重新上屏并重采样反色 */
  if (!state.favicon) icoAbortAll(); else icoResume();
  render(); renderSettings();
  toast('已导入 ' + state.links.length + ' 个磁贴（' + state.cats.length + ' 个分类）');
}

/* ================= preset pack 导入逻辑 ================= */
function catIdByName(name, list){
  for (var i = 0; i < list.length; i++) { if (list[i].name === name) return list[i].id; }
  return '';
}
function pickUrl(it){
  if (typeof it === 'string') return it;
  if (!it || typeof it !== 'object') return '';
  return it.url || it.href || it.link || it.target || it.address || it.src || '';
}
function pickTitle(it, url){
  if (it && typeof it === 'object') {
    var n = it.name || it.title || it.label || it.text || it.desc || '';
    if (n) return String(n);
  }
  return hostOf(url) || '未命名';
}
/* 把 BinixOvO Tab Pro / 预设包 结构（data + categoryOrder + layout）转成本页的 cats + links */
function proToState(d){
  var groups = [];
  var raw = d ? (d.data || d.categories || d.sites || d.bookmarks) : null;
  if (Array.isArray(raw)) {
    raw.forEach(function(g){
      if (!g || typeof g !== 'object') return;
      var itemArr = g.links || g.items || g.sites || g.list || g.children || [];
      groups.push([String(g.name || g.title || g.category || g.cat || g.key || '未分类'), Array.isArray(itemArr) ? itemArr : []]);
    });
  } else if (raw && typeof raw === 'object') {
    Object.keys(raw).forEach(function(k){
      var v = raw[k];
      if (Array.isArray(v)) groups.push([String(k), v]);
      else if (v && typeof v === 'object') {
        var inner = v.links || v.items || v.sites || v.list || [];
        groups.push([String(v.name || v.title || k), Array.isArray(inner) ? inner : []]);
      }
    });
  }
  if (!groups.length) return null;
  var ordered = [];
  var order = (d && Array.isArray(d.categoryOrder)) ? d.categoryOrder.map(String)
            : ((d && Array.isArray(d.catOrder)) ? d.catOrder.map(String) : []);
  order.forEach(function(n){
    for (var i = 0; i < groups.length; i++) {
      if (groups[i][0] === n) { ordered.push(groups.splice(i, 1)[0]); return; }
    }
  });
  groups.forEach(function(g){ ordered.push(g); });

  /* 不再按网址去重：预设包内同一网址可能出现在多个分类（热门网站预设包 330 条里有 30 条重复网址），
     旧版 seen[dkey] 会把重复项直接丢掉，导致「导入条数与预设包不一致」。现在只跳过空网址。 */
  var cats = [], links = [], rawTotal = 0, skipped = 0;
  ordered.forEach(function(pair){
    var name = String(pair[0] || '未分类').slice(0, 24) || '未分类';
    var cid = catIdByName(name, cats);
    if (!cid) { cid = uid(); cats.push({ id: cid, name: name }); }
    pair[1].forEach(function(it){
      rawTotal++;
      var o = (it && typeof it === 'object') ? it : {};
      var url = normUrl(pickUrl(it));
      var isFol = (o.folder === true && Array.isArray(o.items) && o.items.length > 0);
      if (!url) { skipped++; return; }
      var w = spanOf(o.width || o.freeLayoutWidth || o.autoLayoutWidth);
      var h = spanOf(o.height || o.freeLayoutHeight || o.autoLayoutHeight);
      var lk = { id: uid(), title: String(pickTitle(it, url)).slice(0, 60), url: url, cat: cid, width: w, height: h };
      if (isFol) {
        lk.folder = true;
        lk.items = o.items.map(function(x){ return { title: pickTitle(x, pickUrl(x)), url: pickUrl(x) }; });
      }
      lk.x = Math.max(0, Math.round(o.x || 0));
      lk.y = Math.max(0, Math.round(o.y || 0));
      links.push(lk);
    });
  });
  return { cats: cats, links: links, rawTotal: rawTotal, skipped: skipped, freeLayout: !!(d && d.freeLayout === true) };
}
/* 一键导入内置的热门网站预设包（合并，不覆盖已有磁贴；同一网址允许重复存在，与控制磁贴本身的去重策略一致） */
/* V1.3.6：预设包数据（js/preset-data.js，330 条 / 11 分类 / 18KB）改为「用到才加载」——
   首屏不再解析这份常量；主动点「使用/导入热门网站预设包」时才拉取。
   数据与逻辑仍是同一套：window.Binix.presetData.PRESET_HOT → proToState → state。 */
var presetWaiters = null;
function presetHotData(){
  if (window.Binix && window.Binix.presetData && window.Binix.presetData.PRESET_HOT) return window.Binix.presetData.PRESET_HOT;
  if (typeof PRESET_HOT !== 'undefined' && PRESET_HOT) return PRESET_HOT;
  return null;
}
function loadPresetData(cb){
  var ready = presetHotData();
  if (ready) { cb(ready); return; }
  if (presetWaiters) { presetWaiters.push(cb); return; }
  presetWaiters = [cb];
  var finish = function(d){
    var q = presetWaiters || [];
    presetWaiters = null;
    q.forEach(function(fn){ try { fn(d); } catch (e) {} });
  };
  var el = document.createElement('script');
  el.src = 'js/preset-data.js';
  el.async = true;
  el.onload = function(){ finish(presetHotData()); };
  el.onerror = function(){ finish(null); };
  (document.head || document.documentElement).appendChild(el);
}
function importPreset(){
  var ready = presetHotData();
  if (ready) return applyPreset(ready);
  loadPresetData(function(d){
    if (!d) { toast('预设包数据加载失败，请重试'); return; }
    applyPreset(d);
  });
  return null;
}
function applyPreset(PRESET_HOT){
  var r = proToState(PRESET_HOT);
  if (!r || !r.links.length) { toast('预设包数据为空'); return; }
  var rawTotal = r.rawTotal;
  /* 旧实现用 exist[l.url] 跳过「已存在的网址」，会让导入条数少于预设包（同一网址在多个分类出现时被并掉）。
     现在全部导入：同一网址可以有多块磁贴，位置由渲染层自动排布，不会重叠。 */
  var added = 0, newCats = [];
  var existBefore = state.links.length;
  r.links.forEach(function(l){
    var srcName = '';
    for (var i = 0; i < r.cats.length; i++) { if (r.cats[i].id === l.cat) { srcName = r.cats[i].name; break; } }
    if (!srcName) srcName = '未分类';
    var cid = catIdByName(srcName, state.cats);
    if (!cid) { cid = uid(); state.cats.push({ id: cid, name: srcName }); newCats.push(srcName); }
    state.links.push({ id: uid(), title: l.title, url: l.url, cat: cid });
    added++;
  });
  if (!added) { toast('预设包数据为空'); return; }
  activeCat = 'all';
  save(); render(); renderSettings();
  var skip = r.skipped || 0;
  toast('已导入 ' + added + ' 个热门网站' + (newCats.length ? '，新增 ' + newCats.length + ' 个分类' : '')
    + '（预设包 ' + rawTotal + ' 条，含重复网址也全部保留' + (skip ? '，跳过 ' + skip + ' 条空网址' : '') + '；当前共 ' + state.links.length + ' 块磁贴）');
  return { added: added, cats: r.cats.length, rawTotal: rawTotal, skipped: skip, total: state.links.length, before: existBefore };
}
/* ---- 命名空间登记（便于调试与外部扩展） ---- */
window.Binix = window.Binix || {};
window.Binix.scheme = { exportData: exportData, importData: importData, importPreset: importPreset, proToState: proToState, loadPresetData: loadPresetData };

