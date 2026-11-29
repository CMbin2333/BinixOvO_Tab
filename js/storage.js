/* BinixOvO Tab · js/storage.js —— 职责：数据模型与持久化：默认配置、localStorage 状态读写、IndexedDB 媒体存储
 * 依赖：core.js ｜ 暴露：window.Binix.storage */

var LS_KEY = 'binixovo.tab.v1';
var DEF = {
  theme: 'light',
  tile: 92,
  search: 'google',                 /* 原版默认引擎：ENGINES.google（原版 script.js L962/L964） */
  customEngine: 'https://www.bing.com/search?q=%s',   /* 旧版单条自定义模板，仅用于旧数据/旧方案迁移 */
  customEngines: [],                /* 自定义引擎列表：{id,name,url,icon,group}，与原版 state.customEngines 同构 */
  favicon: true,
  faviconMig: 1,
  freeLayout: false,
  tileResizeEnabled: true,
  autoInk: true,
  /* bg：背景。type=color|gradient|image|video；scrim=遮罩强度
   * 图片/视频背景额外带显示方式与自由变换：fit=cover(填满)|contain(完整显示)|stretch(拉伸铺满)|tile(平铺，仅图片)
   * px/py=水平/垂直偏移(%)，zoom=缩放倍数(1~3)，flipX/flipY=水平/垂直镜像
   * 纯色与渐变各自独立记忆（切换类型互不覆盖）：
   *   color=纯色记忆(#rrggbb)，grad={angle:0~360, stops:[{c:'#rrggbb', p:0~100}]}（2~6 个色标，按 p 升序生效），
   *   customColors=用户「保存为色卡」的自定义颜色列表；value 始终为当前生效的 css（纯色 hex 或 linear-gradient(...)） */
  bg: { type: 'color', value: '#ffffff', scrim: 0.3, fit: 'cover', px: 0, py: 0, zoom: 1, flipX: false, flipY: false,
    color: '#ffffff',
    /* picked：用户是否显式选过背景（点过色卡/渐变模板/取色器/上传素材）。
     * 深色主题下"接近纯白的背景压暗成 #0f0f12"的兼容逻辑只对未被显式选择的默认背景生效，
     * 否则用户点白色/浅色色卡会被静默替换成深色，表现为"点了没反应" */
    picked: false,
    grad: { angle: 135, stops: [{ c: '#eef3ff', p: 0 }, { c: '#fdfbff', p: 100 }] },
    customColors: [] },
  cats: [{ id: 'c1', name: '常用' }],
  links: [],
  /* 搜索建议面板（联想词 + 历史搜索记录），与引擎下拉同一套折叠窗口范式：
   * showSearchSuggestion=联想词开关，showSearchHistory=历史记录开关，
   * suggestionAction=选中建议后的动作（direct=直接搜索 / fill=仅填入输入框等待回车），
   * searchHistory=历史关键词（最新在前，最多 10 条，去重） */
  showSearchSuggestion: true,
  showSearchHistory: true,
  suggestionAction: 'direct',
  searchHistory: [],
  /* V1.3.7 导航行为两项开关（设置抽屉「搜索」分区可切换，默认均开启）：
   * autoFocusSearch=新标签页打开后自动聚焦搜索框（扩展环境下用 chrome.tabs.create 打开
   *   index.html?direct=1 的普通标签页替换本页来绕过 Chrome 的新标签页焦点限制），
   * autoOpenUrl=搜索栏输入内容判定为网址时直接在新标签页打开该站点（不走搜索引擎） */
  autoFocusSearch: true,
  autoOpenUrl: true,
  /* 按视图（页面）存坐标：「全部」页与每一个分类页各一套完全独立的磁贴位置与尺寸。
   * views = { <'all' | 分类id>: { items: { <linkId>: {ready,w,h,x,y,placed} }, basis:{s,cols} } }
   * viewScope：数据模型版本，0/1=旧的「按磁贴存坐标」，2=按视图存坐标（迁移完成后置 2） */
  views: {},
  viewScope: 0,
  /* 个人资料（左上角头像区）：
   * name=显示名（空则用 DEFAULT_NAME「CM_Binix」），
   * avatar=头像地址：空串表示用内置 图标.jpg（与原版 Pro 同一张图）；
   * 用户上传的图片会被压缩到 256px 后以 dataURL 内联存储，保证 file:// 双击与扩展加载下都不裂图、离线可用 */
  profile: { name: '', avatar: '' }
};
function clone(o){ return JSON.parse(JSON.stringify(o)); }
/* ================= 「临时收纳」分类归一 + 批次字段校验（V1.0.9） =================
 * 背景：popup 一键压缩把标签页写进 name==='临时收纳' 的分类；为了让左侧栏能按「收纳批次」
 *   展示，链接上多了一个可选字段 b（形如 't<毫秒时间戳>'，本文件与 tiles.js 共用此约定）。
 * 三条硬约束：
 *   1) 不新增顶层状态、不改 cats 结构（仍是 {id,name}），只在链接上增加可选字段 b；
 *   2) 历史版本可能因为重复压缩 / 导入 / 手工建类产生多个同名「临时收纳」分类，
 *      加载时统一归并到第一个，磁贴改挂过去，多余分类移除（并把它的视图坐标一并继承）；
 *   3) 批次标识只认 't'+时间戳；缺失 / 脏值一律删除字段，由渲染层归入「早前收纳」批次。
 *      绝不伪造时间戳，也绝不因为字段损坏丢弃任何磁贴 —— 旧数据零丢失。
 * 说明：本函数只做幂等归一，不写盘；归一结果随下一次 save() 落盘。 */
var BATCH_CAT_NAME = '临时收纳';
var BATCH_ID_RE = /^t\d{10,16}$/;
function normalizeBatchCats(st){
  if (!st || !Array.isArray(st.cats) || !Array.isArray(st.links)) return st;
  var keep = null, dropIds = [];
  st.cats.forEach(function(c){
    if (!c || typeof c !== 'object') return;
    if (String(c.name == null ? '' : c.name).trim() !== BATCH_CAT_NAME) return;
    if (!keep) { keep = c; return; }
    if (c.id && c.id !== keep.id) dropIds.push(c.id);
  });
  if (!keep) return st;
  if (dropIds.length) {
    st.links.forEach(function(l){ if (l && dropIds.indexOf(l.cat) >= 0) l.cat = keep.id; });
    st.cats = st.cats.filter(function(c){ return !c || dropIds.indexOf(c.id) < 0; });
    /* 视图坐标按分类 id 存：被删分类的那一套整体让给保留项，避免磁贴全部回到左上角 */
    if (st.views && typeof st.views === 'object') {
      dropIds.forEach(function(id){
        if (!st.views[id]) return;
        if (!st.views[keep.id]) st.views[keep.id] = st.views[id];
        delete st.views[id];
      });
    }
  }
  st.links.forEach(function(l){
    if (!l || l.cat !== keep.id) return;
    if (typeof l.b === 'string' && BATCH_ID_RE.test(l.b)) return;
    if (Object.prototype.hasOwnProperty.call(l, 'b')) delete l.b;
  });
  return st;
}
function load(){
  try {
    var raw = localStorage.getItem(LS_KEY);
    if (!raw) return clone(DEF);
    var s = JSON.parse(raw) || {};
    normalizeBatchCats(s);
    var out = clone(DEF);
    if (s.theme) out.theme = s.theme;
    if (s.tile) out.tile = s.tile;
    if (s.search) out.search = s.search;
    if (s.customEngine) out.customEngine = s.customEngine;
    /* 自定义引擎：逐条校验必填字段（id/url），分组非法时归一为 search，名称缺失用 id 兜底 */
    if (Object.prototype.toString.call(s.customEngines) === '[object Array]') {
      out.customEngines = s.customEngines.filter(function(c){
        return c && c.id && c.url;
      }).map(function(c){
        return {
          id: String(c.id),
          name: String(c.name || c.id),
          url: String(c.url),
          icon: c.icon ? String(c.icon) : '',
          group: (c.group === 'ai' || c.group === 'media' || c.group === 'custom') ? c.group : 'search'
        };
      });
    }
    out.favicon = s.faviconMig === 1 ? (s.favicon !== false) : true;
    out.faviconMig = 1;
    out.autoInk = s.autoInk !== false;
    out.freeLayout = s.freeLayout === true;
    out.tileResizeEnabled = s.tileResizeEnabled !== false;   /* 尺寸调整与自由排版解耦：默认可用 */
    /* 个人资料：昵称限 24 字；头像只接受「内联 data:image」或「工程内相对图片路径」两种形态，
     * 其它协议（http/file:/javascript 等）一律丢弃回落内置头像，避免裂图与脏数据 */
    if (s.profile && typeof s.profile === 'object'){
      var pn = typeof s.profile.name === 'string' ? s.profile.name.trim().slice(0, 24) : '';
      var pa = typeof s.profile.avatar === 'string' ? s.profile.avatar : '';
      if (pa && !/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(pa) &&
          !/^[\w\-.\u4e00-\u9fa5]+\.(jpg|jpeg|png|webp|gif|svg)$/i.test(pa)) pa = '';
      out.profile = { name: pn, avatar: pa };
    }
    /* 旧数据没有显示方式/变换字段：一律按默认值补齐（填满 · 无偏移 · 100% · 不镜像），不影响已存背景 */
    if (s.bg && s.bg.type) out.bg = {
      type: s.bg.type,
      value: s.bg.value,
      scrim: typeof s.bg.scrim === 'number' ? s.bg.scrim : 0.3,
      fit: (s.bg.fit === 'contain' || s.bg.fit === 'stretch' || s.bg.fit === 'tile') ? s.bg.fit : 'cover',
      px: typeof s.bg.px === 'number' ? Math.max(-50, Math.min(50, s.bg.px)) : 0,
      py: typeof s.bg.py === 'number' ? Math.max(-50, Math.min(50, s.bg.py)) : 0,
      zoom: typeof s.bg.zoom === 'number' ? Math.max(1, Math.min(3, s.bg.zoom)) : 1,
      flipX: s.bg.flipX === true,
      flipY: s.bg.flipY === true,
      /* 是否显式选过背景：只有明确存过 true 才算，旧数据一律按"未显式选择"处理，保持原有深色主题观感 */
      picked: s.bg.picked === true,
      /* 纯色记忆：旧数据没有 color 字段时按「当前 value 是 hex 就用它」兜底，不会把已有纯色背景改掉 */
      color: (function(){
        var reHex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
        if (typeof s.bg.color === 'string' && reHex.test(s.bg.color)) return s.bg.color.toLowerCase();
        var v = String(s.bg.value || '');
        return reHex.test(v) ? v.toLowerCase() : '#ffffff';
      })(),
      /* 渐变记忆：旧数据没有 grad 字段时留空，由 background.gradOf() 从 value 的 css 反解，不丢原渐变 */
      grad: (s.bg.grad && typeof s.bg.grad === 'object' && Array.isArray(s.bg.grad.stops) && s.bg.grad.stops.length) ? s.bg.grad : undefined,
      customColors: Array.isArray(s.bg.customColors)
        ? s.bg.customColors.filter(function(x){ return typeof x === 'string'; }).slice(0, 12)
        : []
    };
    if (Array.isArray(s.cats) && s.cats.length) out.cats = s.cats;
    if (Array.isArray(s.links)) out.links = s.links;
    /* 搜索建议面板：三个开关与动作逐项校验（脏值一律回落默认），历史记录只留非空字符串、去重后最多 10 条 */
    out.showSearchSuggestion = s.showSearchSuggestion !== false;
    out.showSearchHistory = s.showSearchHistory !== false;
    out.suggestionAction = s.suggestionAction === 'fill' ? 'fill' : 'direct';
    /* V1.3.7 导航行为：只有明确存过 false 才算关闭，旧数据（无该键）一律按默认开启处理 */
    out.autoFocusSearch = s.autoFocusSearch !== false;
    out.autoOpenUrl = s.autoOpenUrl !== false;
    if (Array.isArray(s.searchHistory)) {
      var his = [];
      s.searchHistory.forEach(function(k){
        var t = typeof k === 'string' ? k.trim() : '';
        if (t && his.indexOf(t) < 0 && his.length < 10) his.push(t);
      });
      out.searchHistory = his;
    }
    /* 与 Pro 的 localStorage 键互通：主键里没有历史时，读原版写下的 search_history（原版 script.js:935 同键名），
       Pro 与本页交替使用也不会丢历史；反之 saveSearchHistoryKeys() 会把历史镜像回该键 */
    try {
      var hisRaw = localStorage.getItem('search_history');
      if (hisRaw) {
        var hisArr = JSON.parse(hisRaw);
        if (Array.isArray(hisArr) && hisArr.length && !out.searchHistory.length) {
          var his2 = [];
          hisArr.forEach(function(k){
            var t = typeof k === 'string' ? k.trim() : '';
            if (t && his2.indexOf(t) < 0 && his2.length < 10) his2.push(t);
          });
          out.searchHistory = his2;
        }
      }
    } catch (e) {}
    /* 按视图存坐标：views 原样载入；旧数据没有 views / viewScope，交由 freelayout.migrateViews() 一次性迁移 */
    if (s.views && typeof s.views === 'object' && !Array.isArray(s.views)) out.views = s.views;
    out.viewScope = (s.viewScope === 2 && out.views && Object.keys(out.views).length) ? 2 : 0;
    return out;
  } catch (e) { return clone(DEF); }
}
var state = load();
/* ---------------- 落盘合并（性能优化点） ----------------
 * 旧实现：每次 save() 都同步执行 JSON.stringify(state) + localStorage.setItem()。
 * state 里带着全部分类/磁贴/每个页面的视图坐标，序列化成本随数据量线性增长；
 * 而背景滑块、亮度/角度、尺寸输入等交互会以指针事件频率（每秒数十次）连续调用 save()，
 * 主线程被反复阻塞，表现为拖动滑块发涩、动画掉帧。
 * 现在：flush() 这一副作用保持同步（renderGrid→applyToGrid→loadView 依赖它当场生效，
 * 延后会导致拖拽落位被旧视图记录覆盖，因此绝不延后），
 * 只把「序列化 + 写 localStorage」合并成一次延迟写：同一时间窗内的多次调用只落盘一次。
 * 页面隐藏 / 卸载前补写，保证不丢数据。 */
var saveTimer = 0;
var SAVE_DELAY = 120;
function saveNow(){
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
  catch (e) { toast('本地存储空间不足，配置可能未保存'); }
}
function save(){
  /* 落盘前把「当前页面」这套坐标/尺寸写回它自己的视图记录，保证任何一处 save() 都不会串页、不会丢布局 */
  try {
    if (window.Binix && window.Binix.freelayout && typeof window.Binix.freelayout.flush === 'function') {
      window.Binix.freelayout.flush();
    }
  } catch (e) { /* 布局刷盘失败不阻断配置保存 */ }
  if (saveTimer) return;                     /* 已有待写任务：本次调用被合并，不再重复序列化 */
  saveTimer = setTimeout(saveNow, SAVE_DELAY);
}
/* 需要「立刻持久化」的调用方（导入完成、批量写入后等）可主动走 save.now() */
save.now = saveNow;
/* 待写内容不能在关闭页面时丢掉：仅当确实存在待写任务时才补写，
 * 「清空全部数据」这类先 removeItem 再 reload 的流程不会触发（它们不调用 save） */
window.addEventListener('pagehide', function(){ if (saveTimer) saveNow(); });
window.addEventListener('beforeunload', function(){ if (saveTimer) saveNow(); });
document.addEventListener('visibilitychange', function(){ if (document.hidden && saveTimer) saveNow(); });

/* IndexedDB for background media */
var IDB = (function(){
  var p = null;
  function open(){
    if (p) return p;
    p = new Promise(function(res, rej){
      var req;
      try { req = indexedDB.open('binixovo-tab', 1); } catch (e) { rej(e); return; }
      req.onupgradeneeded = function(){
        var db = req.result;
        if (!db.objectStoreNames.contains('media')) db.createObjectStore('media');
      };
      req.onsuccess = function(){ res(req.result); };
      req.onerror = function(){ rej(req.error); };
    });
    return p;
  }
  function run(mode, fn){
    return open().then(function(db){
      return new Promise(function(res, rej){
        var t = db.transaction('media', mode);
        var st = t.objectStore('media');
        var r = fn(st);
        var out;
        if (r) r.onsuccess = function(){ out = r.result; };
        t.oncomplete = function(){ res(out); };
        t.onerror = function(){ rej(t.error); };
        t.onabort = function(){ rej(t.error); };
      });
    });
  }
  return {
    put: function(k, b){ return run('readwrite', function(s){ return s.put(b, k); }); },
    get: function(k){ return run('readonly', function(s){ return s.get(k); }); },
    del: function(k){ return run('readwrite', function(s){ return s.delete(k); }); },
    keys: function(){ return run('readonly', function(s){ return s.getAllKeys(); }); },
    entries: function(prefix){
      return open().then(function(db){
        return new Promise(function(res, rej){
          var t = db.transaction('media', 'readonly');
          var st = t.objectStore('media');
          var out = {};
          var rq = st.openCursor();
          rq.onsuccess = function(){
            var cur = rq.result;
            if (!cur) return;
            var k = String(cur.key == null ? '' : cur.key);
            if (k.indexOf(prefix || '') === 0) out[k] = cur.value;
            try { cur.continue(); } catch (e) {}
          };
          t.oncomplete = function(){ res(out); };
          t.onerror = function(){ rej(t.error); };
          t.onabort = function(){ rej(t.error); };
        });
      });
    }
  };
})();

/* ---- 命名空间登记（便于调试与外部扩展） ---- */
window.Binix = window.Binix || {};
window.Binix.storage = { LS_KEY: LS_KEY, DEF: DEF, clone: clone, load: load, save: save, IDB: IDB, getState: function(){ return state; } };

