/* BinixOvO Tab · js/ui.js —— 职责：界面控制：主题切换与跟随系统、磁贴尺寸、设置抽屉内容、搜索引擎、搜索与时钟
 * 依赖：core.js, storage.js, background.js, icons.js, tiles.js, bookmarks.js, scheme.js ｜ 暴露：window.Binix.ui */

/* ================= theme ================= */
var mq = window.matchMedia('(prefers-color-scheme: dark)');
function currentTheme(){
  return state.theme === 'auto' ? (mq.matches ? 'dark' : 'light') : state.theme;
}
function applyTheme(){
  var t = currentTheme();
  document.documentElement.setAttribute('data-theme', t);
  var bgNow = state.bg || DEF.bg;
  document.documentElement.style.setProperty('--scrim', String(scrimFor(bgNow, t)));
  applyInk();
  if (bgNow.type === 'color' || bgNow.type === 'gradient' || !bgNow.value) applyBg();
}
function applyTileSize(){
  document.documentElement.style.setProperty('--tile', (state.tile || 92) + 'px');
}
(function(){
  var onSysTheme = function(){ if (state.theme === 'auto') { applyTheme(); renderSettings(); } };
  if (mq.addEventListener) mq.addEventListener('change', onSysTheme);
  else if (mq.addListener) mq.addListener(onSysTheme);
})();

/* ================= settings ================= */
/* 纯色预设色卡：12 个，浅色底 8 个 + 深色底 4 个（不少于 8 个，且浅/深都有） */
var COLORS = ['#ffffff', '#f5f5f7', '#faf7f2', '#eaf2ff', '#e9f7f1', '#fdf1f3', '#f7edff', '#fff8e6',
  '#1c1c1e', '#0f172a', '#1f2937', '#12261f'];
/* 渐变模板：与结构体同源，模板只是 angle+stops 的预设，点选后可继续自由编辑 */
var GRAD_TEMPLATES = [
  { name: '晨雾蓝', angle: 135, stops: [{ c: '#eef3ff', p: 0 }, { c: '#fdfbff', p: 100 }] },
  { name: '蜜橘粉', angle: 135, stops: [{ c: '#ffe8d1', p: 0 }, { c: '#ffd9e2', p: 100 }] },
  { name: '青碧天', angle: 135, stops: [{ c: '#d9f5ef', p: 0 }, { c: '#eef7ff', p: 100 }] },
  { name: '薰衣草', angle: 135, stops: [{ c: '#efe5ff', p: 0 }, { c: '#dbe6ff', p: 100 }] },
  { name: '嫩芽绿', angle: 135, stops: [{ c: '#f1f8e8', p: 0 }, { c: '#ddf3e7', p: 100 }] },
  { name: '深海夜', angle: 135, stops: [{ c: '#1b2440', p: 0 }, { c: '#0e1729', p: 100 }] },
  { name: '三色晚霞', angle: 120, stops: [{ c: '#ffd8a8', p: 0 }, { c: '#ff9f9f', p: 50 }, { c: '#7c5cff', p: 100 }] }
];
var GRAD_QUICK = [[0, '↑ 0°'], [45, '↗ 45°'], [90, '→ 90°'], [135, '↘ 135°'], [180, '↓ 180°'], [225, '↙ 225°'], [270, '← 270°'], [315, '↖ 315°']];
/* 渐变编辑区实时同步：静默改动（拖动取色器/滑块）后不重建面板，只刷新预览条与读数 */
function syncGradLive(){
  var g = gradOf(state.bg || DEF.bg);
  var pv = $('#gradPreview');
  if (pv) pv.style.background = gradCssOf(g);
  var av = $('#gradAngleVal');
  if (av) av.textContent = g.angle + '°';
  var al = $('#gradAngle');
  if (al && document.activeElement !== al) al.value = g.angle;
  var rows = document.querySelectorAll('.stop-row');
  for (var i = 0; i < rows.length && i < g.stops.length; i++) {
    var row = rows[i], si = parseInt(row.getAttribute('data-stoprow'), 10);
    var st = g.stops[si];
    if (!st) continue;
    var cn = row.querySelector('.stop-c'), rn = row.querySelector('.stop-p'), nn = row.querySelector('.stop-num');
    if (cn && document.activeElement !== cn) cn.value = st.c;
    if (rn && document.activeElement !== rn) rn.value = Math.round(st.p);
    if (nn && document.activeElement !== nn) nn.value = Math.round(st.p);
  }
}
/* 纯色区实时同步（取色器/hex 输入互为镜像，且预设色卡高亮跟随） */
function syncColorLive(hex){
  var c = hexNorm(hex);
  if (!c) return;
  var hi = $('#bgColorHex'), pk = $('#bgColorPick'), val = $('#bgColorVal');
  if (hi && document.activeElement !== hi) hi.value = c;
  if (pk && document.activeElement !== pk) pk.value = c;
  if (val) val.textContent = c.toUpperCase();
  var btns = document.querySelectorAll('[data-bgtype="color"]');
  for (var i = 0; i < btns.length; i++) {
    if (btns[i].getAttribute('data-val') === c) btns[i].classList.add('on'); else btns[i].classList.remove('on');
  }
}
/* ================= 搜索引擎清单（与 BinixOvO Tab Pro 原版逐项对齐） =================
 * 数据来源：原版 script.js L787–809 `const ENGINES`（18 个内置引擎：id / name / url 模板 / icon / group / placeholder 逐项照搬），
 * 分组沿用原版 script.js L810–815 `ENGINE_GROUPS`：综合搜索(search) → AI 搜索(ai) → 媒体流媒体(media) → 自定义引擎(custom)。
 * 关键词拼接与原版一致：把模板中的 %s 用 encodeURIComponent(关键词) 全局替换（原版 doSearch L17401）；
 * 原版默认引擎为 Google（state.currentEngine 默认取 ENGINES.google.url，原版 script.js L962 / L964）。
 * 图标：原版 18 个内置引擎的 icon 全部是外链 `https://api.xinac.net/icon/?url=<域名>`，
 *       原版目录内只有扩展自身图标 icon16/48/128.png，没有打包任何引擎图标，因此本版同样走外链，
 *       不存在需要复制的本地图标文件；加载成功即缓存，失败回退为品牌色文字徽章。 */
var ENGINE_BUILTINS = [
  /* ---- 综合搜索（原版 group:'search'） ---- */
  { id: 'google',     name: 'Google',     url: 'https://www.google.com/search?q=%s',            icon: 'https://api.xinac.net/icon/?url=www.google.com',    group: 'search', placeholder: 'Google 一下' },
  { id: 'bing',       name: 'Bing',       url: 'https://cn.bing.com/search?q=%s',                 icon: 'https://api.xinac.net/icon/?url=cn.bing.com',       group: 'search', placeholder: '用 Bing 搜索' },
  { id: 'baidu',      name: 'Baidu',      url: 'https://www.baidu.com/s?wd=%s',                   icon: 'https://api.xinac.net/icon/?url=www.baidu.com',     group: 'search', placeholder: '百度一下' },
  { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s',                    icon: 'https://api.xinac.net/icon/?url=duckduckgo.com',    group: 'search', placeholder: 'DuckDuckGo 搜索' },
  { id: 'brave',      name: 'Brave',      url: 'https://search.brave.com/search?q=%s',            icon: 'https://api.xinac.net/icon/?url=search.brave.com',  group: 'search', placeholder: 'Brave Search 搜索' },
  { id: 'sogou',      name: '搜狗',        url: 'https://www.sogou.com/web?query=%s',              icon: 'https://api.xinac.net/icon/?url=www.sogou.com',     group: 'search', placeholder: '搜狗搜索' },
  { id: 'so360',      name: '360搜索',     url: 'https://www.so.com/s?q=%s',                       icon: 'https://api.xinac.net/icon/?url=www.so.com',        group: 'search', placeholder: '360 搜索' },
  { id: 'yahoo',      name: 'Yahoo',      url: 'https://search.yahoo.com/search?p=%s',            icon: 'https://api.xinac.net/icon/?url=search.yahoo.com',  group: 'search', placeholder: 'Yahoo 搜索' },
  /* ---- AI 搜索（原版 group:'ai'） ---- */
  { id: 'chatgpt',    name: 'ChatGPT',    url: 'https://chatgpt.com/?q=%s',                       icon: 'https://api.xinac.net/icon/?url=chatgpt.com',       group: 'ai', placeholder: '向 ChatGPT 提问' },
  { id: 'perplexity', name: 'Perplexity', url: 'https://www.perplexity.ai/search?q=%s',           icon: 'https://api.xinac.net/icon/?url=www.perplexity.ai', group: 'ai', placeholder: '向 Perplexity 提问' },
  { id: 'kimi',       name: 'Kimi',       url: 'https://kimi.moonshot.cn/?q=%s',                  icon: 'https://api.xinac.net/icon/?url=kimi.moonshot.cn',  group: 'ai', placeholder: '向 Kimi 提问' },
  { id: 'doubao',     name: '豆包',        url: 'https://www.doubao.com/?q=%s',                    icon: 'https://api.xinac.net/icon/?url=www.doubao.com',    group: 'ai', placeholder: '向豆包提问' },
  { id: 'metaso',     name: '秘塔AI',      url: 'https://metaso.cn/?q=%s',                         icon: 'https://api.xinac.net/icon/?url=metaso.cn',         group: 'ai', placeholder: '用秘塔 AI 搜索' },
  { id: 'felo',       name: 'Felo',       url: 'https://felo.ai/search?q=%s',                     icon: 'https://api.xinac.net/icon/?url=felo.ai',           group: 'ai', placeholder: '用 Felo 搜索' },
  /* ---- 媒体流媒体（原版 group:'media'） ---- */
  { id: 'bilibili',   name: '哔哩哔哩',    url: 'https://search.bilibili.com/all?keyword=%s',       icon: 'https://api.xinac.net/icon/?url=www.bilibili.com',  group: 'media', placeholder: '搜 B 站视频' },
  { id: 'youtube',    name: 'YouTube',    url: 'https://www.youtube.com/results?search_query=%s', icon: 'https://api.xinac.net/icon/?url=www.youtube.com',   group: 'media', placeholder: '搜 YouTube 视频' },
  { id: 'douyin',     name: '抖音',        url: 'https://www.douyin.com/search/%s',                 icon: 'https://api.xinac.net/icon/?url=www.douyin.com',    group: 'media', placeholder: '搜抖音视频' },
  { id: 'tiktok',     name: 'TikTok',     url: 'https://www.tiktok.com/search?q=%s',               icon: 'https://api.xinac.net/icon/?url=www.tiktok.com',    group: 'media', placeholder: '搜 TikTok 视频' }
];
var ENGINE_GROUPS = [
  { key: 'search', label: '综合搜索' },
  { key: 'ai', label: 'AI 搜索' },
  { key: 'media', label: '媒体流媒体' },
  { key: 'custom', label: '自定义引擎' }
];
/* 兜底文字徽章的品牌色（图标加载失败时显示「品牌色圆角块 + 首字」），取各家品牌主色 */
var ENGINE_COLORS = {
  google: '#4285f4', bing: '#0078d4', baidu: '#2932e1', duckduckgo: '#de5833', brave: '#fb542b',
  sogou: '#ff6d00', so360: '#19b955', yahoo: '#6001d2', chatgpt: '#10a37f', perplexity: '#20808d',
  kimi: '#5b4df5', doubao: '#1664ff', metaso: '#2f6bff', felo: '#0ea5b7', bilibili: '#fb7299',
  youtube: '#ff0000', douyin: '#111111', tiktok: '#111111'
};
/* 旧版精简版的引擎 id 别名（历史导出/旧 localStorage 里出现的写法），载入时归一到原版 id */
var ENGINE_ALIAS = { ddg: 'duckduckgo', so: 'so360', gpt: 'chatgpt', bili: 'bilibili' };
/* 运行时清单 = 18 个内置 + 用户自定义（顺序：内置按原版顺序，自定义按添加顺序） */
var ENGINES = [];

function engHost(url){
  var m = String(url || '').match(/^https?:\/\/([^\/?#]+)/i);
  return m ? m[1].replace(/^www\./i, '') : '';
}
/* 自定义引擎未填图标时，按原版 guessEngineIcon 的思路用同一图标服务抓域名图标 */
function engineGuessIcon(url){
  var h = engHost(url);
  return h ? ('https://api.xinac.net/icon/?url=' + h) : 'https://api.xinac.net/icon/?url=www.google.com';
}
function customEngineList(){
  return Object.prototype.toString.call(state && state.customEngines) === '[object Array]' ? state.customEngines : [];
}
function rebuildEngines(){
  var list = ENGINE_BUILTINS.slice();
  customEngineList().forEach(function(c){
    if (!c || !c.id) return;
    var grp = (c.group === 'ai' || c.group === 'media' || c.group === 'custom') ? c.group : 'search';
    list.push({
      id: c.id,
      name: c.name || c.id,
      url: c.url || '',
      icon: c.icon || engineGuessIcon(c.url),
      group: grp,
      placeholder: c.placeholder || (grp === 'ai' ? ('向 ' + (c.name || c.id) + ' 提问') : ('使用 ' + (c.name || c.id) + ' 搜索')),
      custom: true
    });
  });
  ENGINES = list;
  return ENGINES;
}
function engineGroupOf(e){ return (e && e.group) || 'custom'; }
function engById(id){
  var hit = ENGINES.filter(function(x){ return x.id === id; });
  return hit[0] || null;
}
function engineOf(){ return engById(state.search) || ENGINES[0] || ENGINE_BUILTINS[0]; }
function engineUrl(){
  var e = engineOf();
  return (e && e.url) ? e.url : ENGINE_BUILTINS[0].url;
}
function engineInitials(name){
  var s = String(name || '').trim();
  if (!s) return '?';
  var ch = s.charAt(0);
  return /[a-z]/i.test(ch) ? ch.toUpperCase() : ch;
}
function engineMark(e){
  var color = ENGINE_COLORS[e.id] || (e.custom ? '#5f6470' : '#8e8e93');
  return { mark: engineInitials(e.name || e.id), color: color };
}
function enginePlaceholder(e){
  return (e && e.placeholder) ? e.placeholder : ('在 ' + ((e && e.name) || '搜索引擎') + ' 中搜索，或输入网址后回车');
}

/* ---------- 引擎图标：外链加载成功即缓存，失败回退品牌色文字徽章 ----------
 * 缓存分两层：①localStorage（binixovo.engico.v1）存 dataURL，刷新后同一图标不再发请求；
 * ②.eng-img 元素若被画布跨域污染导致无法转 dataURL，则不落盘，交给浏览器 HTTP 缓存。
 * 视觉兜底：图片未加载完 opacity:0，徽章常驻底层；加载成功加 .has-img 隐藏徽章，
 * 失败加 .show-fallback 永久隐藏图片，因此不会出现空白或裂图。 */
var LS_ENGICO = 'binixovo.engico.v2';
var LS_ENGICO_V1 = 'binixovo.engico.v1';
var ENGICO_TTL = 30 * 24 * 3600 * 1000;   /* 引擎图标缓存有效期：命中即零请求，超期后台静默换新 */
var ENGICO_FAIL_TTL = 6 * 3600 * 1000;    /* 失败结果短期记忆：期内不再重试，避免每次刷新重复请求 */
var engIco = { ok: {}, fail: {}, nofx: {} };  /* ok: id->dataURL；fail: id->失败时间戳（图片加载失败）；
                                                 nofx: id->时间戳（跨域取 dataURL 失败，仍走 <img> + 浏览器 HTTP 缓存） */
var engIcoAt = {};                        /* id -> 落缓存时间戳 */
var engIcoJobs = {};                      /* id -> 正在取图，避免重复请求 */
function engIcoLoad(){
  try {
    var raw = localStorage.getItem(LS_ENGICO);
    if (raw) {
      var o = JSON.parse(raw) || {};
      if (o.v === 2) {
        var ok = (o.ok && typeof o.ok === 'object') ? o.ok : {};
        var at = (o.at && typeof o.at === 'object') ? o.at : {};
        Object.keys(ok).forEach(function(k){
          var v = ok[k];
          if (typeof v === 'string' && v.indexOf('data:') === 0) { engIco.ok[k] = v; engIcoAt[k] = +at[k] || 0; }
        });
        var fail = (o.fail && typeof o.fail === 'object') ? o.fail : {};
        Object.keys(fail).forEach(function(k){ if (!engIco.ok[k]) engIco.fail[k] = +fail[k] || Date.now(); });
        var nofx = (o.nofx && typeof o.nofx === 'object') ? o.nofx : {};
        Object.keys(nofx).forEach(function(k){ if (!engIco.ok[k]) engIco.nofx[k] = +nofx[k] || Date.now(); });
      }
    }
  } catch (e) { engIco = { ok: {}, fail: {}, nofx: {} }; engIcoAt = {}; }
  if (!Object.keys(engIco.ok).length) engIcoMigrateV1();   /* 旧结构自动迁移，异常一律丢弃不报错 */
}
function engIcoMigrateV1(){
  try {
    var old = localStorage.getItem(LS_ENGICO_V1);
    if (!old) return;
    var o1 = JSON.parse(old) || {};
    var ok = (o1.ok && typeof o1.ok === 'object') ? o1.ok : {};
    Object.keys(ok).forEach(function(k){
      var v = ok[k];
      if (typeof v === 'string' && v.indexOf('data:') === 0) { engIco.ok[k] = v; engIcoAt[k] = Date.now(); }
    });
    var fail = (o1.fail && typeof o1.fail === 'object') ? o1.fail : {};
    Object.keys(fail).forEach(function(k){ if (!engIco.ok[k]) engIco.fail[k] = Date.now(); });
    engIcoSave();
    try { localStorage.removeItem(LS_ENGICO_V1); } catch (e) {}
  } catch (e) {}
}
function engIcoSave(){
  try {
    var at = {};
    Object.keys(engIco.ok).forEach(function(k){ at[k] = engIcoAt[k] || 0; });
    localStorage.setItem(LS_ENGICO, JSON.stringify({ v: 2, ok: engIco.ok, at: at, fail: engIco.fail, nofx: engIco.nofx }));
  } catch (e) {
    /* 配额不足：清掉整表重试一次，宁可下次重新缓存，也不要一直写失败 */
    try { localStorage.removeItem(LS_ENGICO); } catch (e2) {}
  }
}
function engIcoStale(id){
  var t = engIcoAt[id] || 0;
  return !t || (Date.now() - t > ENGICO_TTL);
}
function engIcoFailActive(id){
  var t = engIco.fail[id] || 0;
  return !!(t && Date.now() - t < ENGICO_FAIL_TTL);
}
function engIcoNofxActive(id){
  var t = engIco.nofx[id] || 0;
  return !!(t && Date.now() - t < ENGICO_FAIL_TTL);
}
function engIcoMarkNofx(id){
  if (!id || engIco.ok[id]) return;
  engIco.nofx[id] = Date.now();
  engIcoSave();
}
/* 就地刷新已渲染的同 id 图标：不发网络、不重建 DOM，命中缓存直接换成 dataURL */
function engIcoPaint(id, d){
  if (!id || !d) return;
  try {
    var list = document.querySelectorAll("img.eng-img[data-engico='" + String(id).replace(/'/g, "") + "']");
    for (var i = 0; i < list.length; i++) {
      var img = list[i];
      var wrap = img.parentNode;
      if (img.getAttribute('src') !== d) img.setAttribute('src', d);
      if (wrap && wrap.classList) { wrap.classList.remove('show-fallback'); wrap.classList.add('has-img'); }
      if (wrap && wrap.setAttribute) wrap.setAttribute('data-cached', '1');
    }
  } catch (e) {}
}
function engIcoStore(id, d){
  if (!id || !d || typeof d !== 'string') return false;
  if (d.indexOf('data:') !== 0 || d.length > 300000) return false;
  engIco.ok[id] = d;
  engIcoAt[id] = Date.now();
  delete engIco.fail[id];
  engIcoSave();
  engIcoPaint(id, d);
  return true;
}
function engIconSrc(e){
  if (!e) return '';
  if (engIco.ok[e.id]) return engIco.ok[e.id];
  return e.icon || engineGuessIcon(e.url);
}
function engIconWrapClass(e){
  if (!e) return 'engine-icon-wrap';
  if (!engIco.ok[e.id] && engIcoFailActive(e.id)) return 'engine-icon-wrap show-fallback';
  return 'engine-icon-wrap' + (engIco.ok[e.id] ? ' has-img' : '');
}
/* 缓存命中时给外层打 data-cached，配合 CSS 关掉淡入：刷新后首帧即为稳定态，无「字母徽章→图标」闪一下 */
function engIconWrapAttr(e){
  if (!e || !engIco.ok[e.id]) return '';
  return " data-cached='1'";
}
/* 胶囊 / 下拉卡片 / 设置面板共用的图标片段：图片 + 徽章同时输出，靠 class 切换显隐 */
function engIconInner(e){
  if (!e) return '';
  var mk = engineMark(e);
  var badge = "<span class='engine-ic' style='background:" + mk.color + "' aria-hidden='true'>" + esc(mk.mark) + "</span>";
  if (!engIco.ok[e.id] && engIcoFailActive(e.id)) return badge;
  var src = engIconSrc(e);
  if (!src) return badge;
  /* api.xinac.net 回包带 Access-Control-Allow-Origin: *，只有带 crossorigin 加载的图像才不会被画布污染，
     才能 toDataURL 落本地缓存（否则每次刷新都重新请求）；用户自填的图标地址不加该属性，
     避免对方未开 CORS 时图片直接被拒而误判为加载失败。 */
  var cors = /^https:\/\/api\.xinac\.net\/icon\//i.test(src) ? " crossorigin='anonymous'" : '';
  return "<img class='eng-img' alt='' decoding='async' referrerpolicy='no-referrer'" + cors + " data-engico='" + esc(e.id) + "' src='" + esc(src) + "'>" + badge;
}
function engIcoTryCache(id, img){
  try {
    if (!id || engIco.ok[id]) return;
    var w = img.naturalWidth || 32, h = img.naturalHeight || 32;
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var cx = cv.getContext('2d');
    cx.drawImage(img, 0, 0, w, h);
    var d = cv.toDataURL('image/png');
    engIcoStore(id, d);   /* 画布被跨域污染时会抛 SecurityError，由外层 catch 兜住并降级 HTTP 缓存 */
  } catch (e) { /* 不写本地缓存，交给浏览器 HTTP 缓存；不抛未捕获异常 */ }
}
/* 给作用域内所有未绑定的 .eng-img 挂 load / error（幂等，可对下拉、设置面板、胶囊反复调用） */
function bindEngineIconFallback(scope){
  var root = scope || document;
  if (!root || !root.querySelectorAll) return;
  Array.prototype.forEach.call(root.querySelectorAll('img.eng-img'), function(img){
    if (img.getAttribute('data-icobound') === '1') return;
    img.setAttribute('data-icobound', '1');
    var id = img.getAttribute('data-engico') || '';
    var wrap = img.parentNode;
    img.addEventListener('load', function(){
      if (wrap && wrap.classList) { wrap.classList.remove('show-fallback'); wrap.classList.add('has-img'); }
      if (!id) return;
      var cur = img.getAttribute('src') || '';
      if (cur.indexOf('data:') === 0) {
        /* 本身就是缓存直出：补标记，禁用淡入 */
        if (wrap && wrap.setAttribute) wrap.setAttribute('data-cached', '1');
        if (!engIco.ok[id]) { engIco.ok[id] = cur; engIcoAt[id] = Date.now(); engIcoSave(); }
        return;
      }
      if (img.naturalWidth) engIcoTryCache(id, img);
    });
    img.addEventListener('error', function(){
      if (wrap && wrap.classList) { wrap.classList.remove('has-img'); wrap.classList.add('show-fallback'); }
      if (id && !engIco.ok[id]) { engIco.fail[id] = Date.now(); engIcoSave(); }
    });
  });
}
/* ---------- 引擎图标取图落盘：仅首次 / 超期才走网络，成功即存 dataURL，之后刷新零请求 ---------- */
function engIcoBlobToDataUrl(b){
  return new Promise(function(res){
    try {
      var fr = new FileReader();
      fr.onload = function(){ res(String(fr.result || '')); };
      fr.onerror = function(){ res(''); };
      fr.readAsDataURL(b);
    } catch (e) { res(''); }
  });
}
/* 降级通道：Image + canvas（对方开了 CORS 才不会污染画布；file:// 下多半不可用，兜住异常不抛） */
function engIcoCanvasOne(id, url){
  return new Promise(function(res){
    try {
      var done = false;
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      var t = setTimeout(function(){ if (!done) { done = true; res(null); } }, 6000);
      img.onload = function(){
        if (done) return; done = true; clearTimeout(t);
        try {
          var w = img.naturalWidth || 32, h = img.naturalHeight || 32;
          var cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          res(cv.toDataURL('image/png'));
        } catch (e) { res(null); }   /* 画布污染：不落盘，交给浏览器 HTTP 缓存 */
      };
      img.onerror = function(){ if (done) return; done = true; clearTimeout(t); res(null); };
      img.src = url;
    } catch (e) { res(null); }
  });
}
function engIcoFetchOne(id, url){
  if (!id || !url || engIcoJobs[id]) return Promise.resolve(null);
  if (/^data:/i.test(url)) return Promise.resolve(null);
  engIcoJobs[id] = 1;
  var finish = function(d){ delete engIcoJobs[id]; return d || null; };
  var p;
  if (typeof fetch === 'function' && /^https?:/i.test(url)) {
    p = fetch(url, { mode: 'cors', credentials: 'omit' })
      .then(function(r){ if (!r.ok) throw new Error('http ' + r.status); return r.blob(); })
      .then(engIcoBlobToDataUrl)
      .catch(function(){ return ''; });
  } else {
    p = Promise.resolve('');
  }
  return p.then(function(d){
    if (d && engIcoStore(id, d)) return finish(d);
    return engIcoCanvasOne(id, url).then(function(d2){
      if (d2 && engIcoStore(id, d2)) return finish(d2);
      engIcoMarkNofx(id);   /* 两条路都取不到 dataURL：短期不再试，但仍用 <img> 正常显示 */
      return finish(null);
    });
  }).catch(function(){ return finish(null); });
}
/* 空闲预取：只补「未缓存 / 已超期」的引擎，缓存新鲜的一个请求都不发 */
function engIcoPrewarm(){
  var list = [];
  try { list = (typeof ENGINES !== 'undefined' && ENGINES) ? ENGINES : []; } catch (e) { list = []; }
  if (!list || !list.length) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  var todo = [];
  list.forEach(function(e){
    if (!e || !e.id) return;
    var url = e.icon || engineGuessIcon(e.url);
    if (!url || /^data:/i.test(url)) return;
    if (engIco.ok[e.id]) { if (engIcoStale(e.id)) todo.push({ id: e.id, url: url }); return; }
    if (engIcoFailActive(e.id) || engIcoNofxActive(e.id)) return;
    todo.push({ id: e.id, url: url });
  });
  /* 当前引擎优先，其余错峰（18 个引擎约 1.2s 内补齐），避免首屏抢占带宽；
   * 错峰间隔压在 1400ms 总分片内，刷新很快的场景也能在首次会话内完成全量缓存 */
  var cur = '';
  try { cur = (engineOf() || {}).id || ''; } catch (e) { cur = ''; }
  todo.sort(function(a, b){
    if (a.id === cur) return -1;
    if (b.id === cur) return 1;
    return 0;
  });
  todo.slice(0, 24).forEach(function(t, i){
    setTimeout(function(){ engIcoFetchOne(t.id, t.url).catch(function(){}); }, 80 + i * 70);
  });
}
function clearEngIconCache(){
  engIco = { ok: {}, fail: {}, nofx: {} };
  engIcoAt = {};
  engIcoJobs = {};
  try { localStorage.removeItem(LS_ENGICO); } catch (e) {}
  try { localStorage.removeItem(LS_ENGICO_V1); } catch (e) {}
}
/* 历史数据迁移：旧版只有一个「自定义」占位项（模板存在 state.customEngine），
 * 升级后把它落成一条真正的自定义引擎，选中状态不丢；未知 id 回落到原版默认引擎 Google。 */
function migrateEngines(){
  if (!state) return ENGINES;
  if (state.search === 'custom' && state.customEngine) {
    var has = customEngineList().filter(function(c){ return c && c.id === 'custom'; }).length > 0;
    if (!has) {
      var list = customEngineList().slice();
      list.push({ id: 'custom', name: '自定义引擎', url: state.customEngine, icon: engineGuessIcon(state.customEngine), group: 'search' });
      state.customEngines = list;
    }
  }
  if (ENGINE_ALIAS[state.search]) state.search = ENGINE_ALIAS[state.search];
  rebuildEngines();
  if (!engById(state.search)) state.search = ENGINE_BUILTINS[0].id;
  return ENGINES;
}
/* 同步搜索栏：胶囊图标（图片/徽章）、当前引擎名、输入框占位文案，并刷新下拉选中态 */
function syncEngineBtn(){
  var e = engineOf();
  var btn = $('#engineBtn'), wrap = $('#engineIco'), q = $('#q');
  if (btn) {
    btn.setAttribute('data-engine', e.id);
    btn.setAttribute('title', '当前搜索引擎：' + e.name + '，点击切换');
    btn.setAttribute('aria-label', '当前搜索引擎：' + e.name + '，点击切换');
  }
  if (wrap) {
    wrap.className = engIconWrapClass(e);
    wrap.setAttribute('data-icon-label', engineInitials(e.name));
    if (engIco.ok[e.id]) wrap.setAttribute('data-cached', '1');
    else wrap.removeAttribute('data-cached');
    wrap.innerHTML = engIconInner(e);
    bindEngineIconFallback(wrap);
  }
  if (q) {
    var ph = enginePlaceholder(e);
    q.setAttribute('placeholder', ph);
    q.setAttribute('aria-label', ph);
  }
  engMenuSync();
}

/* ================= 引擎下拉面板（键盘可达） =================
 * 交互：点击引擎按钮开合；↑↓ 移动高亮（到边界不越界）、Home/End 跳首尾、
 *       Enter/空格 选中、Esc 关闭并回焦按钮、Tab 关闭、点击面板外空白关闭。
 * 高亮状态只走 .hl 类 + aria-activedescendant，焦点始终留在按钮上，避免焦点在面板内被销毁。 */
var engIdx = -1;
/* ================= 弹出层开合过渡控制器（可打断 + 接续回弹） =================
 * 覆盖搜索栏三类弹出层：① 引擎切换面板 #engineMenu；② 联想词面板；③ 历史记录面板
 * （②③ 是同一个容器 #searchSuggestions 的两种内容模式：空输入=历史、有输入=联想词，
 *  模式切换由 renderSuggestions 里的 pt-swap 单独处理，见下）。
 *
 * 原实现只在展开时播过渡，收起是 remove('show') + hidden=true 一步到位，所以永远看不到消失动画。
 * 这里把「视觉开合」与「是否留在渲染树上」拆开：
 * 1) 收起：先撤 .show 让 opacity / transform 反向补间，等实测 transition-duration（+30ms 兜底）后再 hidden=true；
 * 2) 可打断：收起途中又被打开时元素仍在渲染树上，直接加回 .show，浏览器从当前计算值（中值）继续补间到展开态，
 *    既不跳变也不重播入场——入场只在「hidden:true → false」时用一次强制回流触发，其余情况绝不回流、不重设样式；
 * 3) 打断重开时给容器挂 .pt-quiet，压掉子元素（引擎卡片 engCardIn）入场 keyframes，避免整屏卡片再弹一次；
 *    过渡结束或收起完成立即摘除，任何连点路径都不残留临时 class；全程只切 class，不写内联样式；
 * 4) 状态按元素各自持有（el.__pt），引擎面板与建议面板完全独立：一边正在收、另一边正在开互不影响，
 *    也不共用计时器，快速连续互切不会互相踩掉对方的收尾动作。
 * 5) v1.0.1 起，栏体下沿「拼合态」（.search.open，下圆角归零）不再由调用方各自 add / remove，
 *    而是收敛到本控制器的 barSyncCorner()：判据只有「面板是否还在渲染树上」，hidden 只在 ptFinish 写入，
 *    ptFinish 只由 ptClose 的计时器触发 —— 于是圆角与面板共用同一状态机、同一计时基准，不存在两套计时器。
 *    展开时与 .show 同帧加 .open（同步启动），收起时必须等面板 hidden 之后才撤 .open（延后复原，不提前断裂），
 *    圆角补间时长由 .search[data-pt-panel] 的 --corner-dur 提供，与对应面板时长一致（可被打断反向补间）。
 * 6) 面板开合不受 @media (prefers-reduced-motion: reduce) 压制（见 layout.css 该媒体查询），否则实测时长
 *    会被压成 .01s，收起分支直接收尾、消失动画在实机上不可见；ptDur() 另设 PT_MIN_MS 兜底，双保险。
 * 时长与曲线不新增：直接沿用 CSS 里现有的 .35s / .16s + var(--trans)（cubic-bezier(.25,1,.5,1)）。 */
var ENG_PT_MS = 350;   /* 引擎面板兜底时长（与 layout.css .engine-menu 的 .35s 对齐） */
var SUG_PT_MS = 160;   /* 建议/历史面板兜底时长（与 layout.css .suggestions 的 .16s 对齐） */
/* 面板开合状态（按元素各自持有，引擎面板与建议面板完全独立、互不共用计时器）
 *   hide —— 收起收尾计时器句柄：hidden 只由它触发写入
 *   cls  —— 临时 class（pt-quiet / pt-swap）的清除计时器句柄
 *   done —— 收起完成后才执行的回调（只执行一次）
 *   gen  —— 状态代数：ptOpen / ptClose 每次自增，收尾回调只在「代数未变」时才执行。
 *
 * 实机坑（v1.0.2 修复 R3 —— 面板收起被打断 / 被另一面板接管后栏体不复位的根因）：
 * v1.0.1 的 ptClean() 会把 st.hide 清零却没有 clearTimeout。只要「打断重开」时挂的 pt-quiet
 * 计时器恰好在「重开之后、下一次收起之前」触发，st.hide 就被抹成 0，随后的 ptOpen 再也无法
 * 取消那只仍在途的 hidden 收尾计时器 —— 到点后它照样把刚打开的面板置 hidden=true。
 * 于是 panel 已无 .show 也无计时器，barFlatWanted() 却曾读到 hidden=false，栏体被永久判为
 * 「拼合态」：下圆角不复原、.open 撤不掉、data-pt-panel 残留，下次展开还会按上次的时长基准
 * 被错误压缩。现在用代数判定把「在途收尾」和「当前状态」彻底解耦，任何路径都不会误收尾。*/
function ptState(el){
  var st = el.__pt;
  if (!st) {
    st = { hide: 0, cls: 0, done: null, gen: 0 };
    el.__pt = st;
    /* 兜底自愈：面板自身过渡播完（含被 display:none 打断）时再同步一次栏体，
       任何遗漏的收尾都会在这一刻被 barSyncCorner() 的 reconcile 修正 */
    if (el.addEventListener) {
      el.addEventListener('transitionend', function(ev){
        if (ev && ev.target && ev.target !== el) return;
        if (!el.classList.contains('show')) barSyncCorner(el);
      });
    }
  }
  return st;
}
/* 实测过渡时长（ms）：读 CSS 计算值取最长一项，作为「视觉补间」与「hidden 收尾」的同一计时基准。
 *
 * 实机坑（v1.0.1 修复 R1 的兜底防线，v1.0.2 保留）：系统开启「减少动态效果」时，旧版 CSS 把
 * .engine-menu 的 transition-duration 一起压到 .01s → 这里读到 10ms → 收起分支判定「零时长」
 * 直接 ptFinish，hidden=true 与撤 .show 同帧完成，消失动画在实机上永远看不到。
 * CSS 已让面板开合不受该媒体查询压制；这里再加一道兜底：实测不足 PT_MIN_MS（被压成 .01s /
 * 未定义 / 被别的规则清零）时一律回落到调用方给的基准时长，保证 hidden 的收尾永不早于动画落地。 */
var PT_MIN_MS = 20;
function ptDur(el, fallback){
  var best = -1;
  try {
    var d = getComputedStyle(el).transitionDuration || '';
    d.split(',').forEach(function(t){
      t = String(t).trim();
      if (!t) return;
      var n = parseFloat(t);
      if (isNaN(n)) return;
      var ms = /ms$/i.test(t) ? n : n * 1000;
      if (ms > best) best = ms;
    });
  } catch (e) { best = -1; }
  if (best < PT_MIN_MS) return fallback;   /* 含 best < 0：未取到 / 被压制 / 被清零，统一回落基准值 */
  return best > 1200 ? 1200 : best;
}
/* 只摘临时 class（pt-quiet / pt-swap）并清掉它的计时器。
 * 绝不在这里动 st.hide —— 收尾计时器只由 ptOpen / ptClose 显式取消，
 * 否则会把「正在计时的收尾」变成不可取消的孤儿计时器（即 R3） */
function ptClean(el, st){
  if (st.cls) { clearTimeout(st.cls); st.cls = 0; }
  if (el.classList) {
    el.classList.remove('pt-quiet');
    el.classList.remove('pt-swap');
  }
}
/* ---- 栏体下沿「拼合态」：与弹出层共享同一个状态机与同一计时基准 ----
 * 语义：面板展开（含收起动画进行中）时栏体下圆角为 0，与面板拼成一体；面板真正离场后圆角复原。
 *
 * 判据分两层，缺一不可（v1.0.2 起）：
 *   1) 面板未 hidden（还在渲染树上）；
 *   2) 面板要么带 .show（展开 / 展开动画中），要么挂着收尾计时器（收起动画中）。
 * 只用第 1 条是 v1.0.1 的漏洞：一旦出现「hidden=false 但既无 .show 又无计时器」的断电态，
 * 栏体就被永久判成拼合态，圆角再也不会复原。现在这种断电态被判为「不在」，并且由
 * barReconcile() 主动补写 hidden=true 修好，属于自愈而非只读。
 *
 * 时序不变量：
 *   · ptOpen：hidden=false → 强制回流 → 加 .show → 同一帧 barSyncCorner()（圆角与入场同步启动）；
 *   · ptClose：先挂收尾计时器 → 再撤 .show → 同一帧 barSyncCorner()（圆角不提前复原）；
 *     两行之间不允许出现「既无 .show 又无计时器」的空档，否则栏体会闪一下复原；
 *   · ptFinish：hidden=true → barSyncCorner()（圆角此刻才开始按 --corner-dur 回弹，不提前断裂）；
 *   · 面板收尾播完（transitionend）再兜底同步一次，任何漏网状态在这里收口。
 * 全程不写内联样式，只切 class 与 data 属性，圆角补间时长仍由 .search[data-pt-panel] 提供。 */
function barEl(){ return $('#searchBar'); }
function barPanels(){
  var out = [], m = engMenuEl(), s = sugEl();
  if (m) out.push(m);
  if (s) out.push(s);
  return out;
}
function barPanelMode(el){
  /* 建议 / 历史面板是 .16s 的短时长，引擎面板是 .35s；
   * 用 data 属性交给 CSS 选时长，避免写内联样式（布局与时长仍全部由样式表掌握） */
  return (el && el.id === 'searchSuggestions') ? 'sug' : 'eng';
}
function barPanelFallback(el){
  return barPanelMode(el) === 'sug' ? SUG_PT_MS : ENG_PT_MS;
}
function barPanelLive(el){
  if (!el || el.hidden) return false;
  if (el.classList && el.classList.contains('show')) return true;
  var st = el.__pt;
  return !!(st && st.hide);   /* 收起动画进行中：仍在树上，栏体必须保持拼合 */
}
function barFlatWanted(){
  var list = barPanels();
  for (var i = 0; i < list.length; i++) { if (barPanelLive(list[i])) return true; }
  return false;
}
/* 断电态自愈：未 hidden 却「既无 .show 又无收尾计时器」→ 强制离场并清临时 class，
 * 保证不存在「面板其实已经没了、栏体却永远拼合」的状态 */
function barReconcile(){
  var list = barPanels();
  for (var i = 0; i < list.length; i++) {
    var el = list[i];
    if (!el.classList) continue;
    if (barPanelLive(el)) continue;
    if (el.hidden) continue;
    el.hidden = true;
    var st = el.__pt;
    if (st) ptClean(el, st);
  }
  return list;
}
/* driver：本次驱动栏体的面板（开 / 收都用它决定圆角补间时长）。
 * 显式传入优先；否则优先取带 .show 的那个（真正在展开的），最后回落列表首项 */
function barDrvOf(list, driver){
  if (driver) return driver;
  for (var i = 0; i < list.length; i++) {
    if (list[i].classList && list[i].classList.contains('show')) return list[i];
  }
  return list.length ? list[0] : null;
}
/* 仍在树上的面板里，时长基准最长的那个（引擎 .35s > 建议 .16s）：拼合态一律按它的节奏走 */
function barLongestLive(list){
  var best = null, bestMs = -1;
  for (var i = 0; i < list.length; i++) {
    if (!barPanelLive(list[i])) continue;
    var ms = ptDur(list[i], barPanelFallback(list[i]));
    if (ms > bestMs) { bestMs = ms; best = list[i]; }
  }
  return best;
}
var barModeTimer = 0;
function barClearMode(){
  var bar = barEl();
  if (!bar || !bar.classList) return;
  if (barFlatWanted()) return;   /* 期间又有面板展开：保留当前基准，不清 */
  if (bar.removeAttribute) bar.removeAttribute('data-pt-panel');
}
function barSyncCorner(driver){
  var bar = barEl();
  if (!bar || !bar.classList) return;
  var list = barReconcile();          /* 先修断电态，再判定，保证 flat 与真实视觉一致 */
  var flat = barFlatWanted();
  var drv = barDrvOf(list, driver);
  if (barModeTimer) { clearTimeout(barModeTimer); barModeTimer = 0; }
  /* 先定基准时长，再切 class：
   *   拼合中 → 取「仍在树上的面板里时长最长」的那个，避免短面板（.16s）压住长面板（.35s）的节奏；
   *   复原中 → 取本次收尾的 driver，保证圆角回弹时长与它刚刚播完的动画同一基准。 */
  if (flat) {
    var ld = barLongestLive(list);
    if (ld) bar.setAttribute('data-pt-panel', barPanelMode(ld));
  } else if (drv) {
    bar.setAttribute('data-pt-panel', barPanelMode(drv));
  }
  if (flat) bar.classList.add('open');
  else bar.classList.remove('open');
  if (flat) return;
  /* 圆角回弹播完后清掉 data-pt-panel：不留残值，避免下次展开被上一次的时长基准错误压缩。
   * 面板一旦重新展开，barSyncCorner 会先清掉这个计时器，绝不会误清当前基准。 */
  var ms = drv ? ptDur(drv, barPanelFallback(drv)) : 0;
  barModeTimer = setTimeout(function(){ barModeTimer = 0; barClearMode(); }, ms + 80);
}
function ptFinish(el, st){
  var fn = st.done;
  st.hide = 0;
  st.done = null;
  el.hidden = true;
  ptClean(el, st);
  barSyncCorner(el);        /* 面板真正离场的同一帧，栏体圆角才开始按同一基准回弹 */
  if (fn) { try { fn(); } catch (e) {} }
}
function ptOpen(el, fallback){
  if (!el || !el.classList) return;
  var st = ptState(el);
  st.gen++;                                              /* 作废所有在途收尾（含被打断过的那次） */
  if (st.hide) { clearTimeout(st.hide); st.hide = 0; }
  st.done = null;                                        /* 重开即作废「收起完成后才做」的延迟收尾 */
  var closed = !!el.hidden;
  var interrupted = !closed && !el.classList.contains('show'); /* 收起动画进行中 → 本次属于打断重开 */
  if (closed) {
    el.classList.remove('show');   /* 清掉可能的残值 .show，保证入场过渡真的从基础态播 */
    el.hidden = false;
    void el.offsetWidth;           /* 强制回流：基础态（opacity:0 + translateY(-14px) scale(.94)）就位 */
  }
  if (interrupted) {
    el.classList.add('pt-quiet');
    if (st.cls) clearTimeout(st.cls);
    st.cls = setTimeout(function(){ st.cls = 0; ptClean(el, st); }, ptDur(el, fallback) + 30);
  }
  el.classList.add('show');
  barSyncCorner(el);   /* 与 .show 同一帧：栏体下圆角归零与面板入场同步启动（同一状态机、同一基准） */
}
function ptClose(el, fallback, done){
  if (!el || !el.classList) return;
  var st = ptState(el);
  st.gen++;                    /* 代数 +1：之前排队的所有收尾（含被打断过的那次）全部作废 */
  if (st.hide) { clearTimeout(st.hide); st.hide = 0; }
  if (el.hidden && !el.classList.contains('show')) {   /* 已完全收起：无需再播，但延迟收尾仍要执行 */
    el.classList.remove('show');
    ptClean(el, st);
    st.done = null;
    barSyncCorner(el);
    if (done) { try { done(); } catch (e) {} }
    return;
  }
  st.done = done || null;
  var gen = st.gen;
  var ms = ptDur(el, fallback);        /* ptDur 已保证 >= 基准值，这里没有「零时长直接收尾」分支 */
  /* 先挂计时器、后撤 .show：栏体判据里「收尾计时器」是面板仍在树的凭证，
     两行之间不能存在「既无 .show 又无计时器」的空档 */
  st.hide = setTimeout(function(){
    if (st.gen !== gen) return;        /* 期间被重开 / 重新收起：本次收尾作废，绝不误隐藏当前面板 */
    ptFinish(el, st);
  }, ms + 30);
  el.classList.remove('show');         /* 撤 .show → opacity / transform 反向补间（栏体圆角此时不动） */
  barSyncCorner(el);
}
function engMenuEl(){ return $('#engineMenu'); }
function engMenuItems(){ return $$('#engineMenu .eng-unit'); }
function engineIsOpen(){
  var m = engMenuEl();
  return !!(m && !m.hidden && m.classList.contains('show'));
}
function engMenuSync(){
  var items = engMenuItems();
  if (!items.length) return;
  items.forEach(function(el){
    var on = el.getAttribute('data-eng') === state.search;
    el.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) el.classList.add('on'); else el.classList.remove('on');
  });
}
function engMenuHl(i, scroll){
  var items = engMenuItems();
  if (!items.length) return;
  if (i < 0) i = 0;
  if (i > items.length - 1) i = items.length - 1;
  engIdx = i;
  items.forEach(function(el, k){
    if (k === i) el.classList.add('hl'); else el.classList.remove('hl');
  });
  var btn = $('#engineBtn'), cur = items[i];
  if (btn && cur) btn.setAttribute('aria-activedescendant', cur.id);
  if (scroll && cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
}
/* 网格二维导航：先算当前网格实际的列数（读取 grid-template-columns 的轨道数），
 * ↑↓ 跨行、←→ 跨列；越出当前分组时自动跳到上一组末项 / 下一组首项（原版为整套网格，本版分组后补此衔接）。 */
function engMenuCols(grid){
  if (!grid) return 1;
  var t = '';
  try { t = getComputedStyle(grid).gridTemplateColumns || ''; } catch (err) { t = ''; }
  var n = t.split(' ').filter(function(x){ return x && x !== 'none'; }).length;
  return n > 0 ? n : 1;
}
function engMenuStep(dx, dy){
  var items = engMenuItems();
  if (!items.length) return;
  var cur = items[engIdx < 0 ? 0 : engIdx];
  if (!cur) return;
  var grid = cur.closest ? cur.closest('.engine-grid') : null;
  var group = grid && grid.parentNode ? grid.parentNode : null;
  var inGroup = grid ? Array.prototype.slice.call(grid.querySelectorAll('.eng-unit')) : items;
  var gi = inGroup.indexOf(cur);
  if (gi < 0) gi = 0;
  if (dy) {
    var t = gi + dy * engMenuCols(grid);
    if (t < 0) {
      var prev = group && group.previousElementSibling;
      var pl = prev && prev.querySelectorAll ? prev.querySelectorAll('.eng-unit') : [];
      if (pl.length) { engMenuHl(items.indexOf(pl[pl.length - 1]), true); return; }
      t = 0;
    }
    if (t > inGroup.length - 1) {
      var next = group && group.nextElementSibling;
      var nl = next && next.querySelectorAll ? next.querySelectorAll('.eng-unit') : [];
      if (nl.length) { engMenuHl(items.indexOf(nl[0]), true); return; }
      t = inGroup.length - 1;
    }
    engMenuHl(items.indexOf(inGroup[t]), true);
    return;
  }
  if (dx) {
    /* ←→ 跨列；与 ↑↓ 同理，走出本分组网格时跳到上一组末项 / 下一组首项，
     * 否则在分组最后一行的边界上会"按键无反应"（如 3 列网格末行只剩 1 项时）。 */
    var k = gi + dx;
    if (k < 0) {
      var pv = group && group.previousElementSibling;
      var pl = pv && pv.querySelectorAll ? pv.querySelectorAll('.eng-unit') : [];
      if (pl.length) { engMenuHl(items.indexOf(pl[pl.length - 1]), true); return; }
      k = 0;
    }
    if (k > inGroup.length - 1) {
      var nx = group && group.nextElementSibling;
      var nl = nx && nx.querySelectorAll ? nx.querySelectorAll('.eng-unit') : [];
      if (nl.length) { engMenuHl(items.indexOf(nl[0]), true); return; }
      k = inGroup.length - 1;
    }
    engMenuHl(items.indexOf(inGroup[k]), true);
  }
}
/* 下拉内容：按 ENGINE_GROUPS 分组渲染成网格卡片，DOM 结构对齐原版
 * （.engine-group > .engine-group-title + .engine-grid > .eng-unit[.active|.on]），
 * 卡片内含 18px 品牌图标 + 名称 + 选中勾（原版用 .active 表示选中，本版沿用 .on 作状态类，视觉等价）。 */
function engMenuMarkup(){
  return ENGINE_GROUPS.map(function(g){
    var list = ENGINES.filter(function(e){ return engineGroupOf(e) === g.key; });
    if (!list.length) return '';
    var cards = list.map(function(e){
      var idx = ENGINES.indexOf(e), on = state.search === e.id;
      return "<button class='eng-unit" + (on ? ' on' : '') + "' type='button' role='option' id='engOpt" + idx + "' data-eng='" + esc(e.id) + "' aria-selected='" + (on ? 'true' : 'false') + "'>" +
        "<span class='" + engIconWrapClass(e) + "'" + engIconWrapAttr(e) + ">" + engIconInner(e) + "</span>" +
        "<span class='eng-nm'>" + esc(e.name) + "</span>" +
        "<svg class='ic eng-tick' aria-hidden='true'><use href='#i-check'></use></svg>" +
      "</button>";
    }).join('');
    return "<div class='engine-group'><div class='engine-group-title'>" + esc(g.label) + "</div>" +
      "<div class='engine-grid' role='group' aria-label='" + esc(g.label) + "'>" + cards + "</div></div>";
  }).join('');
}
function openEngineMenu(){
  var m = engMenuEl(), btn = $('#engineBtn');
  if (!m || !btn || engineIsOpen()) return;
  /* 两个下拉共用栏体下沿与 .open 拼合态：先收建议面板，保证同一时刻只有一个窗口展开 */
  if (typeof closeSuggestions === 'function') closeSuggestions(false);
  m.innerHTML = engMenuMarkup();
  /* 展开：完全收起时正常播入场；收起动画途中被再次打开时，ptOpen 从当前视觉状态反向补间，不重播入场、不跳变。
   * 栏体下圆角归零由 ptOpen 内部的 barSyncCorner 在同一帧完成，与面板入场同步启动（不再在这里各自 add('open')） */
  ptOpen(m, ENG_PT_MS);
  btn.setAttribute('aria-expanded', 'true');
  var cur = 0;
  ENGINES.forEach(function(e, i){ if (e.id === state.search) cur = i; });
  bindEngineIconFallback(m); /* 面板刚重建：给新出来的引擎图标挂加载/失败回退 */
  engMenuHl(cur, false);
  setTimeout(function(){ document.addEventListener('pointerdown', engDocDown, true); }, 0);
}
function closeEngineMenu(refocus){
  var m = engMenuEl(), btn = $('#engineBtn');
  if (!m) return;
  /* 收起：撤 .show 反向补间，过渡结束（实测时长 +30ms）才 hidden；期间元素仍在渲染树上，
   * 若此时被再次打开，ptOpen 会从当前中值继续补间回去，不跳变、不重播入场。
   * 栏体 .open 不再由这里延迟撤：交给 ptFinish → barSyncCorner，判据是「面板是否还在树上」，
   * 因此圆角一定在收起动画播完、hidden 写下的同一帧才开始回弹，既不会提前复原造成断裂，
   * 也不会因为另一个面板接上而抢错状态。 */
  ptClose(m, ENG_PT_MS);
  engIdx = -1;
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    btn.removeAttribute('aria-activedescendant');
    if (refocus) btn.focus();
  }
  document.removeEventListener('pointerdown', engDocDown, true);
}
/* ---------- 面板外点击：只关面板，吞掉本次手势，绝不穿透到磁贴 ----------
 * 背景：面板打开时用户在面板外按下鼠标，pointerdown 会先关闭面板，随后浏览器照常派发
 * click / 默认跳转，落到 #grid 的点击委托（打开磁贴 / 文件夹浮层）或 <a href> 上，
 * 表现为「点面板外一下把磁贴打开了」。这里用一次性标记把它吃掉。
 * 具体做法：
 * 1) engSwallowArm 在 pointerdown 捕获阶段（document 级）把标记清零 —— 每次新手势先复位；
 * 2) engDocDown 判定按下点落在面板外 → 关闭面板并把标记置 true，同时 stopPropagation，
 *    让 #grid 的拖拽/多选/右键等 pointerdown 逻辑本次不启动（滚轮滚动不受影响）；
 * 3) engSwallowClick 在 document 捕获阶段吃掉紧随其后的 click：preventDefault 阻断 <a> 跳转，
 *    stopImmediatePropagation 阻断 #grid 委托与其它 click 监听，然后清标记；
 * 4) 兜底 600ms 自动过期，避免「按下后没产生 click」（如拖动）时把后续正常点击吃掉。 */
var engSwallow = false, engSwallowTimer = 0;
function engSwallowArm(){ engSwallow = false; }
function engSwallowExpire(){
  if (engSwallowTimer) { clearTimeout(engSwallowTimer); engSwallowTimer = 0; }
  engSwallow = false;
}
function engSwallowClick(e){
  if (!engSwallow) return;
  engSwallowExpire();
  e.preventDefault();
  e.stopPropagation();
  if (e.stopImmediatePropagation) e.stopImmediatePropagation();
}
function bindEngSwallow(){
  if (bindEngSwallow.__bound) return;
  bindEngSwallow.__bound = true;
  document.addEventListener('pointerdown', engSwallowArm, true);
  document.addEventListener('click', engSwallowClick, true);
}
function engDocDown(e){
  var m = engMenuEl(), btn = $('#engineBtn'), bar = $('#searchBar');
  if (m && m.contains(e.target)) return;                    /* 面板内部：正常选中引擎 */
  if (btn && btn.contains(e.target)) return;                /* 引擎按钮：交给自己的 toggle */
  if (bar && bar.contains(e.target)) {                      /* 搜索栏本体：关闭但不吞点击，输入框照常聚焦/定位光标 */
    closeEngineMenu(false);
    return;
  }
  closeEngineMenu(false);                                   /* 面板外：关闭 + 本次手势作废 */
  engSwallow = true;
  if (engSwallowTimer) clearTimeout(engSwallowTimer);
  engSwallowTimer = setTimeout(engSwallowExpire, 600);
  if (e.stopPropagation) e.stopPropagation();               /* 不再触发磁贴拖拽 / 多选 / 右键等 pointerdown 逻辑 */
}
/* 切换引擎：写状态 + 落盘 + 同步按钮/placeholder；返回切换后的引擎对象（供提示文案使用） */
function setEngine(id){
  if (!id) return null;
  var hit = ENGINES.filter(function(x){ return x.id === id; })[0];
  if (!hit) return null;
  state.search = id;
  save();
  syncEngineBtn();
  renderSettings();
  return engineOf();
}
function engMenuPick(){
  var items = engMenuItems(), el = items[engIdx];
  if (!el) return;
  var picked = setEngine(el.getAttribute('data-eng'));
  closeEngineMenu(true);
  if (picked) toast('搜索引擎已切换为 ' + picked.name);
}
function engineBtnToggle(){
  if (engineIsOpen()) closeEngineMenu(true); else openEngineMenu();
}
function engineMenuKeydown(e){
  var k = e.key;
  if (!engineIsOpen()) {
    if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ' || k === 'Spacebar') {
      e.preventDefault();
      openEngineMenu();
    }
    return;
  }
  var n = engMenuItems().length;
  if (k === 'ArrowDown') { e.preventDefault(); engMenuStep(0, 1); return; }
  if (k === 'ArrowUp')   { e.preventDefault(); engMenuStep(0, -1); return; }
  if (k === 'ArrowRight'){ e.preventDefault(); engMenuStep(1, 0); return; }
  if (k === 'ArrowLeft') { e.preventDefault(); engMenuStep(-1, 0); return; }
  if (k === 'Home')      { e.preventDefault(); engMenuHl(0, true); return; }
  if (k === 'End')       { e.preventDefault(); engMenuHl(n - 1, true); return; }
  if (k === 'Enter' || k === ' ' || k === 'Spacebar') { e.preventDefault(); engMenuPick(); return; }
  if (k === 'Escape')    { e.preventDefault(); e.stopPropagation(); closeEngineMenu(true); return; }
  if (k === 'Tab')       { closeEngineMenu(false); return; }
}

/* 输入框内键盘：输入框下方是搜索建议面板（历史搜索记录 + 联想词），与引擎下拉共用同一套开合/导航范式。
 * 优先级：建议面板已展开 → 面板全量接管（↑↓ Home End 导航、Enter/Tab 选中、Esc 关闭）；
 *        引擎下拉已展开 → 交给引擎面板（它在栏左按钮上，是用户主动打开的）；
 *        两者都没开 → ↑/↓ 展开建议面板，Enter 仍交给搜索提交（不破坏回车搜索）。 */
function searchInputKeydown(e){
  if (typeof suggestionsOpen === 'function' && suggestionsOpen()) {
    if (suggestionsKeydown(e)) {
      /* 面板展开时按键已被面板消费：阻止同一按键再走到 app.js 的「回车直接搜索」，避免双重触发 */
      e.stopImmediatePropagation();
      return;
    }
  }
  if (engineIsOpen()) {
    engineMenuKeydown(e);
    /* 下拉展开时的 Enter/空格 只用于「选中引擎」：阻止冒泡到搜索提交，
       否则会同一按键里既切换引擎、又拿输入框里的旧词立刻发起一次跳转 */
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') e.stopImmediatePropagation();
    return;
  }
  var k = e.key;
  if (k === 'ArrowDown' || k === 'ArrowUp') {
    e.preventDefault();
    if (typeof sugAvail === 'function' && sugAvail()) openSuggestions();
    else openEngineMenu();
  }
}
/* 搜索栏三件套（引擎按钮 / 放大镜 / 下拉面板）只绑定一次；放大镜点击走与回车完全相同的 doSearch */
function bindEngineUI(){
  bindEngSwallow(); /* 面板外点击拦截：全局一次性绑定，幂等 */
  try { bindSuggestionUI(); } catch (err) {} /* 搜索建议面板：聚焦/输入展开 + 行内点击 + 设置项，幂等 */
  var btn = $('#engineBtn'), menu = $('#engineMenu'), go = $('#searchGo');
  if (btn && !btn.__engBound) {
    btn.__engBound = true;
    btn.addEventListener('click', engineBtnToggle);
    btn.addEventListener('keydown', engineMenuKeydown);
  }
  if (menu && !menu.__engBound) {
    menu.__engBound = true;
    menu.addEventListener('keydown', engineMenuKeydown);
    menu.addEventListener('click', function(e){
      var it = e.target.closest ? e.target.closest('.eng-unit') : null;
      if (!it) return;
      engIdx = engMenuItems().indexOf(it);
      engMenuPick();
    });
  }
  var q = $('#q');
if (q && !q.__engBoundKey) {
  q.__engBoundKey = true;
  q.addEventListener('keydown', searchInputKeydown);
}
if (go && !go.__engBound) {
    go.__engBound = true;
    go.addEventListener('click', function(){ doSearch(); });
  }
  bindEngSettings(); /* 设置面板里的引擎切换与自定义引擎增删改（委托一次即可） */
}


/* ================= 自定义引擎：新增 / 编辑 / 删除（事件委托，面板重绘后依然有效） =================
 * 编辑即时保存：name/url/icon 走 change（失焦提交），分组走点击；地址模板必须包含 %s（与原版 addCustomEngineBtn 校验一致）。
 * 删除采用「连点两次确认」，避免误触，也不弹系统 confirm（file:// 与 puppeteer 都能稳定跑）。 */
var engNewGroup = 'search';
var engDelArmed = {};
function engToast$(msg){ if (typeof toast === 'function') toast(msg); }
function addCustomEngineFromForm(){
  var box = document.querySelector("#drawerBody [data-engnew='1']");
  if (!box) return;
  function v(k){ var el = box.querySelector("[data-engnewfield='" + k + "']"); return el ? String(el.value || '').trim() : ''; }
  var name = v('name'), url = v('url'), icon = v('icon');
  if (!name) { engToast$('请填写引擎名称'); return; }
  if (!url || url.indexOf('%s') < 0) { engToast$('搜索地址必须包含 %s'); return; }
  var id = 'custom_' + Date.now().toString(36);
  var list = customEngineList().slice();
  list.push({ id: id, name: name, url: url, icon: icon || engineGuessIcon(url), group: engNewGroup || 'search' });
  state.customEngines = list;
  save();
  rebuildEngines();
  syncEngineBtn();
  renderSettings(true);
  engToast$('已添加自定义引擎 · ' + name);
}
function updateCustomEngine(id, field, val){
  var list = customEngineList().slice();
  var hit = list.filter(function(c){ return c && c.id === id; })[0];
  if (!hit) return;
  var v = String(val == null ? '' : val).trim();
  if (field === 'url') {
    if (!v || v.indexOf('%s') < 0) { engToast$('搜索地址必须包含 %s，已还原'); renderSettings(true); return; }
    hit.url = v;
    if (!hit.icon) hit.icon = engineGuessIcon(v);
  } else if (field === 'name') {
    if (!v) { engToast$('名称不能为空，已还原'); renderSettings(true); return; }
    hit.name = v;
  } else if (field === 'icon') {
    hit.icon = v || engineGuessIcon(hit.url);
    delete engIco.ok[hit.id]; delete engIco.fail[hit.id]; engIcoSave(); /* 换了图标地址：清掉旧缓存重新拉 */
  } else if (field === 'group') {
    hit.group = v;
  }
  state.customEngines = list;
  save();
  rebuildEngines();
  syncEngineBtn();
  renderSettings(true);
}
function removeCustomEngine(id){
  var now = Date.now();
  if (!engDelArmed[id] || now - engDelArmed[id] > 4000) {
    engDelArmed[id] = now;
    var btn = document.querySelector("#drawerBody [data-engdel='" + String(id).replace(/'/g, "\\'") + "']");
    if (btn) { btn.classList.add('armed'); btn.setAttribute('title', '再点一次确认删除'); }
    var nm = (customEngineList().filter(function(c){ return c && c.id === id; })[0] || {}).name || id;
    engToast$('再点一次删除「' + nm + '」');
    return;
  }
  delete engDelArmed[id];
  state.customEngines = customEngineList().filter(function(c){ return c && c.id !== id; });
  if (state.search === id) state.search = ENGINE_BUILTINS[0].id; /* 删掉的正是当前引擎：回落到原版默认引擎 */
  save();
  rebuildEngines();
  syncEngineBtn();
  renderSettings(true);
  engToast$('已删除自定义引擎');
}
/* ================= 搜索建议面板（历史搜索记录 + 联想词） =================
 * 视觉与交互完全对齐上面的引擎切换下拉：同一外壳 .engine-menu（同宽、同底部圆角、同 --search-bg 不透明底色、
 * 同阴影、同展开动效）、同一层叠与吞手势机制（.search z-index:20 → 面板 z-index:70，点面板外只关不穿透）、
 * 同一键盘范式（↑↓ 导航、Home/End、Enter/空格 选中、Tab 关闭、Esc 关闭并回焦输入框）。
 * 差异仅在内容：极简单列——空输入只列历史；有输入时历史命中置顶并带极轻圆点标记，其余为联想词，
 * 两段之间最多一条 1px 极细分隔线；行内只有「一行文字 + 可选圆点」，无图标列、无分组标题、无清除入口。
 * 数据：state.searchHistory（最多 10 条，去重，最新在前）+ 联想词（双通道取词，见下，失败回落本地历史匹配）。 */
var SUG_MAX_ROWS = 8;      /* 联想词最多展示条数 */
var SUG_SHOW_ROWS = 8;     /* 面板单列最多展示行数（历史命中 + 联想词合计），配合 36px 行高使总高 ≈ 300px < 320px */
var HIS_MAX_ROWS = 10;     /* 历史记录最多保留条数 */
var SUG_FETCH_DELAY = 60;  /* 输入防抖（ms）——与原版 suggestionTimer 同节奏 */
/* 联想词双通道（原 Bing osjson 已失效：302 到 cn.bing.com 后返回 204 空体且无 ACAO，任何加载方式都取不到词）：
 * ① 扩展页（chrome-extension://）：manifest host_permissions 已放行 https://*，跨域不受 CORS 限制，直接 fetch JSON；
 *    但 MV3 的 extension_pages CSP 固定 script-src 'self'，远程 <script> 会被拦，扩展环境不能走 JSONP。
 * ② http(s) / file://：没有 CORS 头可用，改走 JSONP 脚本注入，不受 CORS 约束（file:// 下同样可用）。 */
var SUG_ENDPOINT_FETCH = 'https://www.baidu.com/sugrec?prod=pc&wd=';
var SUG_ENDPOINT_JSONP = 'https://suggestion.baidu.com/su?ie=utf-8&cb=';
var SUG_ENDPOINT = SUG_ENDPOINT_FETCH;  /* 兼容对外只读导出 sug.endpoint */
var SUG_JSONP_CB = '__binixSug';
var SUG_TIMEOUT = 2500;    /* 单次联想词请求超时兜底（ms）：超时按失败处理，进失败短期缓存 */
var SUG_FAIL_TTL = 60000;  /* 失败短期缓存有效期（ms）：同一关键词 60s 内不再重复请求 */
var sugItems = [];         /* 当前面板可选项（键盘导航的扁平序列）：[{kind:'history'|'sug', text}] */
var sugIdx = -1;
var sugCache = {};         /* 联想词缓存：keyword -> [string] */
var sugFail = {};          /* 失败短期缓存：keyword -> 时间戳（SUG_FAIL_TTL 内不再重复请求，避免每次输入都重试） */
var sugSeq = 0;            /* 请求序号：输入变化后丢弃旧响应 */
var sugTimer = 0;
function sugEl(){ return $('#searchSuggestions'); }
function suggestionsOpen(){
  var m = sugEl();
  return !!(m && !m.hidden && m.classList.contains('show'));
}
/* 面板是否有内容可展示：两个开关至少开一个 */
function sugAvail(){ return !!(state.showSearchSuggestion || state.showSearchHistory); }
/* 本地联想：接口不可用（file:// / 断网）时，用历史记录里以关键词开头或包含关键词的词兜底 */
function sugLocalMatch(kw){
  kw = String(kw || '').trim();
  if (!kw) return [];
  var low = kw.toLowerCase(), out = [];
  (state.searchHistory || []).forEach(function(t){
    if (t === kw) return;
    if (t.toLowerCase().indexOf(low) >= 0 && out.length < SUG_MAX_ROWS) out.push(t);
  });
  return out;
}
/* 是否扩展页：chrome-extension:// 下 host_permissions 已放行 https://*，可直连 fetch；但远程 script 会被 CSP 拦 */
function sugIsExt(){
  try { return /^(chrome-extension|moz-extension|safari-web-extension):$/i.test(location.protocol); } catch (e) { return false; }
}
/* 文本转对象（sugrec 以 text/plain 返回 JSON，不能直接用 r.json()） */
function sugParseText(t){
  try { return JSON.parse(String(t == null ? '' : t).replace(/^\uFEFF/, '')); } catch (e) { return null; }
}
/* 兼容三种返回体：sugrec {g:[{q,s:[...]}]}、suggestion.su {s:[...]}、osjson [q,[...]] */
function sugParseJson(d){
  var out = [], isArr = function(v){ return Object.prototype.toString.call(v) === '[object Array]'; };
  if (!d) return out;
  if (isArr(d)) {
    var arr = (d.length > 1 && isArr(d[1])) ? d[1] : d;
    arr.forEach(function(x){ if (typeof x === 'string') out.push(x); });
    return out;
  }
  var g = d.g || d.s;
  if (isArr(g)) {
    g.forEach(function(it){
      if (typeof it === 'string') { out.push(it); return; }
      if (!it || typeof it !== 'object') return;
      if (typeof it.q === 'string') out.push(it.q);
      if (isArr(it.s)) it.s.forEach(function(x){ if (typeof x === 'string') out.push(x); });
    });
  }
  return out;
}
/* 扩展环境取词：host_permissions 放行跨域，fetch 拿到 {g:[...]} */
function sugFetchJson(kw, ok, err){
  try {
    fetch(SUG_ENDPOINT_FETCH + encodeURIComponent(kw), { credentials: 'omit', cache: 'no-store' })
      .then(function(r){ if (!r || !r.ok) throw new Error('bad'); return r.text(); })
      .then(function(t){ ok(sugParseJson(sugParseText(t))); })
      .catch(function(){ err(); });
  } catch (e) { err(); }
}
/* 网页 / file:// 取词：JSONP 脚本注入（回调名唯一，settle 后立刻移除脚本与全局回调，不残留 DOM 与全局变量） */
var sugCbSeq = 0;
function sugFetchJsonp(kw, ok, err){
  var name = SUG_JSONP_CB + (++sugCbSeq);
  var s = document.createElement('script');
  var fin = false;
  var cleanup = function(){
    try { delete window[name]; } catch (e) { window[name] = undefined; }
    if (s && s.parentNode) s.parentNode.removeChild(s);
  };
  window[name] = function(d){ if (fin) return; fin = true; cleanup(); ok(sugParseJson(d)); };
  s.charset = 'utf-8';
  s.src = SUG_ENDPOINT_JSONP + name + '&wd=' + encodeURIComponent(kw);
  s.onerror = function(){ if (fin) return; fin = true; cleanup(); err(); };
  try {
    (document.head || document.documentElement).appendChild(s);
  } catch (e) { if (!fin) { fin = true; cleanup(); err(); } }
}
/* 联想词取数：优先 window.Binix.suggestionProvider(kw, cb)（便于自定义 / 离线），否则按环境选通道 */
function fetchSuggestions(kw, cb){
  kw = String(kw || '').trim();
  if (!kw) { cb([]); return; }
  if (Object.prototype.hasOwnProperty.call(sugCache, kw)) { cb(sugCache[kw]); return; }
  /* 失败短期缓存命中：直接返回空，走本地历史/本地兜底，不再对同一关键词重复发起请求 */
  if (sugFail[kw] && (Date.now() - sugFail[kw]) < SUG_FAIL_TTL) { cb([]); return; }
  var settled = false;
  var done = function(list){
    if (settled) return;
    settled = true;
    var out = [], seen = {};
    (list || []).forEach(function(x){
      var t = String(x == null ? '' : x).trim();
      if (!t || t === kw || seen[t] || out.length >= SUG_MAX_ROWS) return;
      seen[t] = 1; out.push(t);
    });
    sugCache[kw] = out;
    delete sugFail[kw];
    cb(out);
  };
  /* 失败：记下时间戳（SUG_FAIL_TTL 内不再重试），回调空列表让面板只显示历史记录，不抛异常、不卡输入 */
  var fail = function(){
    if (settled) return;
    settled = true;
    sugFail[kw] = Date.now();
    cb([]);
  };
  var prov = window.Binix && Binix.suggestionProvider;
  if (typeof prov === 'function') {
    try { prov(kw, done); } catch (e) { fail(); }
    return;
  }
  /* 按加载方式选通道：扩展页走 fetch（host_permissions 免 CORS），http/file:// 走 JSONP（免 CORS）。
     两者都加超时兜底，失败只记失败缓存并回调空列表，面板回落历史 + 本地前缀匹配，不抛未捕获异常。 */
  var timer = setTimeout(fail, SUG_TIMEOUT);
  var okList = function(list){ clearTimeout(timer); done(list); };
  var badOne = function(){ clearTimeout(timer); fail(); };
  if (sugIsExt()) sugFetchJson(kw, okList, badOne);
  else sugFetchJsonp(kw, okList, badOne);
}
/* 联想词行把匹配到的前缀加粗（与正式版 .highlight 同语义，但只高亮输入的前缀，避免满屏强调色） */
function sugHiText(text, kw){
  text = String(text || ''); kw = String(kw || '');
  if (!kw || text.toLowerCase().indexOf(kw.toLowerCase()) !== 0) return esc(text);
  return '<b>' + esc(text.slice(0, kw.length)) + '</b>' + esc(text.slice(kw.length));
}
/* ---------- 极简单列行模型：历史命中前置 + 纯联想词在后 ----------
 * 空输入：只出历史搜索记录（最近使用在前）；无历史则整个面板不弹。
 * 有输入：先把历史里被关键词命中的条目置顶并加极轻圆点标记，再放联想词；两段之间最多一条 1px 极细分隔线。
 * 联想词请求未返回 / 失败时不做骨架、不报错，仅按上面的规则静默展示。 */
function sugRowHtml(it, kw){
  var tx = it.hist ? esc(it.text) : sugHiText(it.text, kw);
  /* 圆点只在「有输入且该行命中历史」时出现：空输入整屏都是历史，再打点就成了冗余装饰 */
  var mark = (it.hist && kw) ? "<span class='sug-mark' aria-hidden='true'></span>" : '';
  return "<div class='sug-item' role='option' id='sugOpt" + it.i + "' data-sug='" + it.i +
    "' data-kind='" + (it.hist ? 'history' : 'sug') + "' aria-selected='false' title='" + esc(it.text) + "'>" +
    "<span class='sug-tx'>" + tx + "</span>" + mark +
  "</div>";
}
/* 历史命中判定：历史条目包含关键词，或关键词包含历史条目（双向包含，覆盖“输入更短前缀”的场景） */
function sugHistHit(t, kw){
  t = String(t == null ? '' : t).toLowerCase();
  kw = String(kw == null ? '' : kw).toLowerCase();
  if (!t || !kw) return false;
  return t.indexOf(kw) >= 0 || kw.indexOf(t) >= 0;
}
function buildSugRows(kw){
  kw = String(kw || '').trim();
  var his = state.showSearchHistory ? (state.searchHistory || []) : [];
  var rows = [], seen = {};
  var push = function(t, hist){
    if (rows.length >= SUG_SHOW_ROWS) return;
    t = String(t == null ? '' : t).trim();
    if (!t) return;
    var low = t.toLowerCase();
    if (seen[low]) return;
    seen[low] = 1;
    rows.push({ text: t, hist: !!hist });
  };
  if (!kw) {
    his.slice(0, SUG_SHOW_ROWS).forEach(function(t){ push(t, true); });
    return { rows: rows, split: -1 };
  }
  /* 前置块：历史里被关键词命中的条目（保持历史原有顺序：最新在前） */
  his.forEach(function(t){ if (sugHistHit(t, kw)) push(t, true); });
  /* 后置块：联想词（命中缓存用缓存，否则本地历史前缀兜底） */
  if (state.showSearchSuggestion) {
    var src = (sugCache[kw] && sugCache[kw].length) ? sugCache[kw] : sugLocalMatch(kw);
    src.forEach(function(t){
      var h = false;
      for (var i = 0; i < his.length; i++) {
        if (sugHistHit(his[i], t)) { h = true; break; }
      }
      push(t, h);
    });
  }
  /* 联想词里与历史条目匹配的也前置：稳定重排，保持各自原有相对顺序 */
  var hits = [], rest = [];
  rows.forEach(function(r){ (r.hist ? hits : rest).push(r); });
  rows = hits.concat(rest);
  return { rows: rows, split: (hits.length > 0 && rest.length > 0) ? hits.length : -1 };
}
/* 渲染面板：默认读输入框当前值；keepText 记录重绘前的高亮项，重绘后按文本还原，避免异步取词把高亮打回原位。
 * 返回 false 表示当前没有任何可展示内容（调用方据此收起面板，不留空状态文案）。 */
function renderSuggestions(kw){
  var m = sugEl();
  if (!m) return false;
  var q = $('#q');
  kw = String(kw == null ? (q ? q.value : '') : kw).trim();
  var keepText = (sugItems[sugIdx] || {}).text || '';
  var model = buildSugRows(kw);
  sugItems = model.rows;
  if (!sugItems.length) { m.innerHTML = ''; return false; }
  var html = '';
  sugItems.forEach(function(it, i){
    it.i = i;
    if (i === model.split) html += "<div class='sug-sep' role='presentation'></div>";
    html += sugRowHtml(it, kw);
  });
  /* 历史记录面板 ↔ 联想词面板是同一容器的两种内容模式：面板已展开时只让行内容浅入（.pt-swap，.16s 同曲线），
   * 绝不重播面板整体入场；同模式内逐字重绘（mode 不变）不加任何动画，保持打字时零抖动 */
  var mode = kw ? 'sug' : 'his';
  var maySwap = !m.hidden && m.classList.contains('show') && m.__ptMode && m.__ptMode !== mode;
  m.__ptMode = mode;
  m.innerHTML = html;
  if (maySwap) {
    var pst = ptState(m);
    m.classList.remove('pt-swap');
    void m.offsetWidth; /* 只为重启这 .16s 的行内容浅入，面板容器自身不回流、不重播入场 */
    m.classList.add('pt-swap');
    if (pst.cls) clearTimeout(pst.cls);
    pst.cls = setTimeout(function(){ pst.cls = 0; ptClean(m, pst); }, SUG_PT_MS + 30);
  }
  /* 还原高亮（同一文本仍在列表里才恢复），否则按“无高亮”起手 */
  var idx = -1;
  if (keepText) sugItems.forEach(function(it, i){ if (it.text === keepText) idx = i; });
  sugHl(idx, false);
  return true;
}
function sugHl(i, scroll){
  var m = sugEl();
  if (!m) return;
  var n = sugItems.length;
  if (n) {
    if (i < 0) i = scroll ? n - 1 : -1;
    if (i >= n) i = scroll ? 0 : n - 1;
  } else i = -1;
  if (!scroll && (i < 0 || i >= n) && n) i = Math.min(i, n - 1);
  sugIdx = (i >= 0 && i < n) ? i : -1;
  Array.prototype.forEach.call(m.querySelectorAll('.sug-item'), function(el, k){
    var on = k === sugIdx;
    el.classList.toggle('hl', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on && scroll && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  });
  var q = $('#q');
  if (q && sugIdx >= 0) q.setAttribute('aria-activedescendant', 'sugOpt' + sugIdx);
  else if (q) q.removeAttribute('aria-activedescendant');
}
function sugPanelShow(){
  var m = sugEl(), q = $('#q');
  if (!m || suggestionsOpen()) return;
  /* 展开：完全收起时正常播入场；收起动画途中被再次打开时从当前视觉状态反向补间（不重播、不跳变）。
   * 栏体下圆角归零同样由 ptOpen 内部的 barSyncCorner 在同一帧完成 */
  ptOpen(m, SUG_PT_MS);
  if (q) q.setAttribute('aria-expanded', 'true');
  bindEngineIconFallback(m);
  setTimeout(function(){ document.addEventListener('pointerdown', sugDocDown, true); }, 0);
}
function openSuggestions(){
  var m = sugEl();
  if (!m || !sugAvail()) return;
  /* 与引擎下拉互斥：同一时刻只开一个窗口（两者共用栏体下沿拼合态） */
  if (engineIsOpen()) closeEngineMenu(false);
  /* 没有任何可展示内容（空输入且无历史 / 输入且无命中）时干脆不弹面板，不留空状态文案 */
  if (!renderSuggestions()) { if (suggestionsOpen()) closeSuggestions(false); return; }
  sugPanelShow();
}
function closeSuggestions(refocus){
  var m = sugEl(), q = $('#q');
  if (!m) return;
  /* 收起：与引擎面板同一套逻辑——先播 .16s 反向过渡，结束后才 hidden；途中重开会平滑接续回去。
   * 栏体 .open 交给 ptFinish → barSyncCorner：判据是「任一面板是否还在树上」，
   * 因此下圆角一定在收起动画播完、hidden 写下的同一帧才开始回弹（不提前断裂，也不与引擎面板抢状态） */
  ptClose(m, SUG_PT_MS);
  sugItems = [];
  sugIdx = -1;
  if (q) {
    q.setAttribute('aria-expanded', 'false');
    q.removeAttribute('aria-activedescendant');
    if (refocus) {
      q.focus();
      try { q.setSelectionRange(q.value.length, q.value.length); } catch (e) {}
    }
  }
  document.removeEventListener('pointerdown', sugDocDown, true);
}
/* 对外旧名（与正式版 hideSuggestions 同语义）：只收起，不回焦 */
function hideSuggestions(){ closeSuggestions(false); }
/* ---------- 面板外点击：只关面板，吞掉本次手势，绝不穿透到磁贴 ----------
 * 与引擎下拉完全同一套机制（复用 engSwallow 标记）：pointerdown 捕获阶段判定落点在面板外 →
 * 关面板 + 置标记 + stopPropagation（本次不启动磁贴拖拽/多选），随后 click 捕获阶段吞掉，
 * 600ms 兜底过期。搜索栏本体与引擎按钮 / 放大镜的同栏点击不吞手势，交给各自逻辑。 */
function sugDocDown(e){
  var m = sugEl(), bar = $('#searchBar'), btn = $('#engineBtn'), q = $('#q');
  if (m && m.contains(e.target)) return;
  if (btn && btn.contains(e.target)) { closeSuggestions(false); return; }
  /* 栏体内部：点在输入框上属于「继续输入」，不关面板；放大镜照常提交搜索 */
  if (q && (e.target === q || q.contains(e.target))) return;
  if (bar && bar.contains(e.target)) { closeSuggestions(false); return; }
  closeSuggestions(false);
  engSwallow = true;
  if (engSwallowTimer) clearTimeout(engSwallowTimer);
  engSwallowTimer = setTimeout(engSwallowExpire, 600);
  if (e.stopPropagation) e.stopPropagation();
}
/* 选中当前高亮项：direct=直接搜索（走 doSearch，与放大镜/回车同一条路径）；fill=仅填入等回车 */
function sugPick(){
  var it = sugItems[sugIdx], q = $('#q');
  if (!it || !q) return;
  q.value = it.text;
  closeSuggestions(false);
  if (state.suggestionAction === 'direct') { doSearch(); return; }
  q.focus();
  try { q.setSelectionRange(q.value.length, q.value.length); } catch (e) {}
}
/* 输入框键盘 → 面板导航：返回 true 表示本次按键已被面板消费 */
function suggestionsKeydown(e){
  var k = e.key, n = sugItems.length;
  if (k === 'ArrowDown') { e.preventDefault(); sugHl(sugIdx < 0 ? 0 : sugIdx + 1, true); return true; }
  if (k === 'ArrowUp')   { e.preventDefault(); sugHl(sugIdx < 0 ? n - 1 : sugIdx - 1, true); return true; }
  if (k === 'Home')      { e.preventDefault(); sugHl(0, true); return true; }
  if (k === 'End')       { e.preventDefault(); sugHl(n - 1, true); return true; }
  if (k === 'Enter' || k === ' ' || k === 'Spacebar') {
    e.preventDefault();
    if (sugIdx >= 0) { sugPick(); return true; }
    /* 未选中任何项：收起面板，回车照旧直接搜索当前输入（交回 app.js 的 doSearch） */
    closeSuggestions(false);
    return false;
  }
  if (k === 'Tab') {
    if (sugIdx >= 0) { e.preventDefault(); sugPick(); return true; }
    closeSuggestions(false);
    return false;
  }
  if (k === 'Escape') { e.preventDefault(); closeSuggestions(true); return true; }
  return false;
}
/* ---------- 历史记录读写 ---------- */
/* 与原版 Pro 同名的 localStorage 键镜像（原版 script.js:915-935 取 suggestion_select/suggestion_action、
   926-927 取 show_search_suggestion/show_search_history、935 与 17412-17417 读写 search_history，
   19399-19404 设置面板开关写 show_search_suggestion）。主键 binixovo.tab.v1 仍是唯一真源，
   这里只做兼容镜像：与本页交替使用时双方都能读到对方写下的设置，写入失败静默忽略 */
function mirrorSugKeys(){
  try {
    localStorage.setItem('search_history', JSON.stringify((state.searchHistory || []).slice(0, HIS_MAX_ROWS)));
    localStorage.setItem('show_search_suggestion', state.showSearchSuggestion === false ? 'false' : 'true');
    localStorage.setItem('show_search_history', state.showSearchHistory === false ? 'false' : 'true');
    localStorage.setItem('suggestion_action', state.suggestionAction === 'fill' ? 'fill' : 'direct');
  } catch (e) {}
}
function pushSearchHistory(q){
  q = String(q || '').trim();
  if (!q) return false;
  var list = (state.searchHistory || []).filter(function(k){ return k !== q; });
  list.unshift(q);
  if (list.length > HIS_MAX_ROWS) list.length = HIS_MAX_ROWS;
  state.searchHistory = list;
  try { save(); } catch (e) {}
  mirrorSugKeys();
  return true;
}
function removeSearchHistory(t){
  state.searchHistory = (state.searchHistory || []).filter(function(k){ return k !== t; });
  try { save(); } catch (e) {}
  mirrorSugKeys();
  if (suggestionsOpen()) renderSuggestions();
  renderSettings();
}
function clearSearchHistory(){
  state.searchHistory = [];
  try { save(); } catch (e) {}
  mirrorSugKeys();
  if (suggestionsOpen()) renderSuggestions();
  renderSettings();
  toast('已清空搜索历史');
}
/* ---------- 输入框监听：空输入只出历史；有输入出联想词（历史命中前置） ---------- */
function onSearchInput(){
  var q = $('#q');
  if (!q) return;
  var kw = q.value.trim();
  if (sugTimer) { clearTimeout(sugTimer); sugTimer = 0; }
  sugSeq++;
  if (!sugAvail()) { closeSuggestions(false); return; }
  openSuggestions();                       /* 先出历史命中 / 本地兜底；请求回来再按缓存重绘 */
  if (!state.showSearchSuggestion || !kw) return;
  var seq = sugSeq;
  sugTimer = setTimeout(function(){
    fetchSuggestions(kw, function(){
      if (seq !== sugSeq) return;          /* 输入已变化：丢弃这次过期响应 */
      if (!renderSuggestions(kw)) { if (suggestionsOpen()) closeSuggestions(false); return; }
      /* 联想词回来后才第一次有内容（此前无历史命中、面板未展开）：补一次展开；焦点已离开则不抢 */
      if (!suggestionsOpen() && document.activeElement === q) sugPanelShow();
    });
  }, SUG_FETCH_DELAY);
}
function bindSuggestionUI(){
  if (typeof bindEngSwallow === 'function') bindEngSwallow();
  var q = $('#q'), m = sugEl();
  if (q && !q.__sugBound) {
    q.__sugBound = true;
    q.setAttribute('aria-controls', 'searchSuggestions');
    q.setAttribute('aria-expanded', 'false');
    q.addEventListener('focus', function(){ if (sugAvail() && !engineIsOpen()) openSuggestions(); });
    q.addEventListener('input', onSearchInput);
  }
  if (m && !m.__sugBound) {
    m.__sugBound = true;
    /* 行内按下不抢焦点：input 保持焦点，键盘仍能接着导航（与引擎面板“焦点留在按钮上”一致） */
    m.addEventListener('pointerdown', function(e){
      var t = e.target;
      if (t && t.closest && t.closest('[data-sug]')) e.preventDefault();
    });
    m.addEventListener('click', function(e){
      var t = e.target;
      if (!t || !t.closest) return;
      var row = t.closest('[data-sug]');
      if (row) {
        e.preventDefault(); e.stopPropagation();
        sugIdx = parseInt(row.getAttribute('data-sug'), 10);
        sugPick();
      }
    });
  }
  bindSugSettings();
  /* 启动即补齐与原版 Pro 同名的镜像键，保证首次输入前 search_history / show_search_* 就已存在 */
  mirrorSugKeys();
}
/* 设置面板「搜索」分区里的建议开关 / 动作 / 清空按钮（#drawerBody 委托，一次绑定） */
function bindSugSettings(){
  var body = document.getElementById('drawerBody');
  if (!body || body.__sugSetBound) return;
  body.__sugSetBound = true;
  body.addEventListener('click', function(e){
    var t = e.target;
    if (!t || !t.closest) return;
    var sw = t.closest('#sugSw,#hisSw');
    if (sw) {
      e.preventDefault(); e.stopPropagation();
      var key = sw.id === 'sugSw' ? 'showSearchSuggestion' : 'showSearchHistory';
      state[key] = !state[key];
      try { save(); } catch (err) {}
      mirrorSugKeys();
      sw.classList.toggle('on', state[key]);
      sw.setAttribute('aria-checked', String(state[key]));
      renderSettings();
      if (!sugAvail()) closeSuggestions(false);
      else if (suggestionsOpen()) renderSuggestions();
      return;
    }
    var act = t.closest('[data-sugact]');
    if (act) {
      e.preventDefault(); e.stopPropagation();
      var v = act.getAttribute('data-sugact');
      if (v === 'direct' || v === 'fill') {
        state.suggestionAction = v;
        try { save(); } catch (err) {}
        mirrorSugKeys();
        renderSettings();
        toast(v === 'direct' ? '选中建议后：直接搜索' : '选中建议后：仅填入输入框');
      } else if (v === 'clear') clearSearchHistory();
    }
  });
}
function bindEngSettings(){
  var body = document.getElementById('drawerBody');
  if (!body || body.__engSetBound) return;
  body.__engSetBound = true;
  body.addEventListener('click', function(e){
    var t = e.target;
    if (!t || !t.closest) return;
    var pick = t.closest('[data-engset]');
    if (pick) { e.preventDefault(); e.stopPropagation(); setEngine(pick.getAttribute('data-engset')); return; }
    var seg = t.closest('[data-enggrp]');
    if (seg) { e.preventDefault(); e.stopPropagation(); updateCustomEngine(seg.getAttribute('data-enggrp'), 'group', seg.getAttribute('data-enggrpval')); return; }
    var nseg = t.closest('[data-engnewgrp]');
    if (nseg) {
      e.preventDefault(); e.stopPropagation();
      engNewGroup = nseg.getAttribute('data-engnewgrp') || 'search';
      var box = nseg.parentNode;
      if (box) Array.prototype.forEach.call(box.querySelectorAll('[data-engnewgrp]'), function(b){
        b.classList.toggle('on', b === nseg);
      });
      return;
    }
    var del = t.closest('[data-engdel]');
    if (del) { e.preventDefault(); e.stopPropagation(); removeCustomEngine(del.getAttribute('data-engdel')); return; }
    var add = t.closest('[data-engadd]');
    if (add) { e.preventDefault(); e.stopPropagation(); addCustomEngineFromForm(); return; }
  });
  body.addEventListener('change', function(e){
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var f = t.getAttribute('data-engfield');
    if (!f) return;
    updateCustomEngine(t.getAttribute('data-engid'), f, t.value);
  });
}

/* ================= 设置分区：手风琴折叠 =================
 * 折叠状态用独立键保存（binixovo.tab.sec.v1），不进 state、不参与方案导出/导入；
 * 分区顺序固定，默认只展开「背景」。 */
var LS_SEC = 'binixovo.tab.sec.v1';
var SEC_IDS = ['appearance', 'bg', 'tiles', 'search', 'data'];
var SEC_DEFAULT = ['bg'];
var secOpen = null;
function loadSecOpen(){
  var out = {};
  var raw = null;
  try { raw = localStorage.getItem(LS_SEC); } catch (e) {}
  if (raw) {
    try {
      var o = JSON.parse(raw);
      if (o && Object.prototype.toString.call(o.sec) === '[object Array]') {
        SEC_IDS.forEach(function(id){ out[id] = o.sec.indexOf(id) >= 0; });
        return out; /* 空数组同样有效：用户主动「全部收起」 */
      }
    } catch (e) {}
  }
  SEC_IDS.forEach(function(id){ out[id] = SEC_DEFAULT.indexOf(id) >= 0; });
  return out;
}
function secState(){ if (!secOpen) secOpen = loadSecOpen(); return secOpen; }
function saveSecOpen(){
  var st = secState();
  var ids = SEC_IDS.filter(function(id){ return st[id] === true; });
  try { localStorage.setItem(LS_SEC, JSON.stringify({ sec: ids })); } catch (e) {}
}
function isSecOpen(id){ return secState()[id] === true; }
function secEl(id){
  return document.querySelector("section.set-sec[data-sec='" + id + "']");
}
/* 把折叠状态应用到 DOM；animate=false 用于整块重绘后静默恢复 */
function secApply(id, open, animate){
  var sec = secEl(id);
  if (!sec) return;
  var hd = sec.querySelector('.set-hd'), bd = sec.querySelector('.set-bd');
  if (open) sec.classList.add('open'); else sec.classList.remove('open');
  if (hd) hd.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (!bd) return;
  if (!animate) {
    bd.style.transition = 'none';
    bd.style.maxHeight = open ? 'none' : '0px';
    void bd.offsetHeight;
    bd.style.transition = '';
    return;
  }
  if (open) {
    bd.style.maxHeight = bd.scrollHeight + 'px';
    var fin = function(){
      bd.removeEventListener('transitionend', fin);
      if (sec.classList.contains('open')) bd.style.maxHeight = 'none';
    };
    bd.addEventListener('transitionend', fin);
    setTimeout(fin, 420);
  } else {
    bd.style.maxHeight = bd.scrollHeight + 'px';
    void bd.offsetHeight;
    bd.style.maxHeight = '0px';
  }
}
/* 展开后把分区标题滚到面板可视区顶部，窄屏也不至于把标题顶出屏幕 */
function secScrollIntoView(id){
  var body = document.getElementById('drawerBody');
  var sec = secEl(id);
  if (!body || !sec) return;
  var rb = body.getBoundingClientRect(), rs = sec.getBoundingClientRect();
  var delta = rs.top - rb.top + body.scrollTop - 6;
  var top = Math.max(0, Math.round(delta));
  if (body.scrollTo) body.scrollTo({ top: top, behavior: 'smooth' });
  else body.scrollTop = top;
}
function secToggle(id, doScroll){
  var open = !isSecOpen(id);
  secState()[id] = open;
  saveSecOpen();
  secApply(id, open, true);
  if (open && doScroll !== false) secScrollIntoView(id);
  return open;
}
function secSetAll(open){
  var st = secState();
  SEC_IDS.forEach(function(id){ st[id] = open; secApply(id, open, true); });
  saveSecOpen();
  var body = document.getElementById('drawerBody');
  if (body && open && body.scrollTo) body.scrollTo({ top: 0, behavior: 'smooth' });
  return open;
}
/* 分区外壳：标题整行可点，带箭头、aria 与右侧配置摘要 */
function secWrap(id, title, sum, inner){
  var open = isSecOpen(id);
  return `<section class='set-sec${open ? ' open' : ''}' data-sec='${id}'>
      <h4 class='set-hd' id='secHd-${id}' role='button' tabindex='0' aria-expanded='${open ? 'true' : 'false'}' aria-controls='secBd-${id}' title='点击展开或收起「${title}」'>
        <svg class='ic set-hd-ic' aria-hidden='true'><use href='#i-chev'></use></svg>
        <span class='set-hd-t'>${title}</span>
        <span class='set-hd-sum' id='secSum-${id}'>${sum}</span>
      </h4>
      <div class='set-bd' id='secBd-${id}' role='region' aria-labelledby='secHd-${id}'>${inner}</div>
    </section>`;
}
/* 各分区标题右侧「当前配置摘要」的唯一计算源：renderSettings 与 secRefresh 共用，避免两处口径漂移 */
function secSumTexts(){
  var bg = state.bg || DEF.bg;
  var scrim = Math.round(scrimFor(bg, currentTheme()) * 100);
  var themeList = [['light', '浅色'], ['dark', '深色'], ['auto', '跟随系统']];
  var sizeList = [[84, '小'], [92, '中'], [104, '大']];
  var nameOf = function(list, v, def){
    for (var i = 0; i < list.length; i++) { if (list[i][0] === v) return list[i][1]; }
    return def;
  };
  var fitMap = {};
  if (typeof BG_FITS !== 'undefined') BG_FITS.forEach(function(f){ fitMap[f[0]] = f[1]; });
  var typeMap = { color: '纯色', gradient: '渐变', image: '图片', video: '视频' };
  var curType = typeMap[bg.type] || '纯色';
  var sAppearance = nameOf(themeList, state.theme, '浅色') + ' · 磁贴' + nameOf(sizeList, state.tile, '中') + ' · 反色' + (state.autoInk ? '开' : '关');
  var sBg = curType;
  if (bg.type === 'color') sBg += ' ' + String(bgColorOf(bg)).toUpperCase();
  else if (bg.type === 'gradient') { var gS = gradOf(bg); sBg += ' ' + gS.angle + '° · ' + gS.stops.length + ' 色标'; }
  else sBg += ' · ' + (fitMap[bgFitOf(bg)] || '填满');
  sBg += ' · 遮罩 ' + scrim + '%';
  var engNow = engineOf();
  var sSearch = engNow.name + (engNow.custom ? '（自定义）' : '')
    + ' · 聚焦' + (state.autoFocusSearch !== false ? '开' : '关')
    + ' · 网址直开' + (state.autoOpenUrl !== false ? '开' : '关');
  var sTiles = '尺寸' + nameOf(sizeList, state.tile, '中') + ' · 自由排版' + (state.freeLayout ? '开' : '关') + ' · 图标缓存' + (state.favicon ? '开' : '关');
  var sData = (state.links || []).length + ' 个磁贴 · ' + (state.cats || []).length + ' 个分类';
  return { appearance: sAppearance, bg: sBg, search: sSearch, tiles: sTiles, data: sData };
}
/* 遮罩建议文案（只读）：渲染严格按用户设定值（scrimFor），这里只回答"要不要给一行提示"。
 * 背景明暗落在中灰地带时文字对比度容易不足，旧版会自动抬遮罩覆盖用户值；现在改为提示用户自行决定，
 * 不写 state、不改滑块值、不参与 --scrim 计算。 */
function scrimAdviceText(){
  var pct = (typeof scrimAdvice === 'function') ? scrimAdvice(state.bg || DEF.bg) : null;
  if (pct === null || pct === undefined) return '';
  return '当前背景处于中灰地带，文字对比度可能不足，建议遮罩 ≥' + pct + '%（仅建议，不会自动改动你的设置）。';
}
/* 拖动遮罩滑块时就地刷新建议行，不重建面板、不打断拖动 */
function syncScrimAdvice(){
  var el = document.getElementById('scrimAdvice');
  if (!el) return;
  var txt = scrimAdviceText();
  el.textContent = txt;
  if (txt) el.removeAttribute('hidden'); else el.setAttribute('hidden', '');
}
/* 就地刷新摘要：开关类控件不重建面板（避免打断拖动/焦点），只同步标题右侧文案 */
function secRefresh(){
  var m = secSumTexts();
  SEC_IDS.forEach(function(id){
    var el = document.querySelector("section.set-sec[data-sec='" + id + "'] .set-hd-sum");
    if (el && el.textContent !== m[id]) el.textContent = m[id];
  });
  return m;
}
function renderSettings(){
  /* 版本号统一取自 core.js 的 BINIX_BUILD，避免 index.html 里的静态文案与构建号漂移 */
  var vt = document.getElementById('verTag');
  if (vt && window.BINIX_BUILD) vt.textContent = 'build ' + window.BINIX_BUILD;
  var bg = state.bg || DEF.bg;
  var scrim = Math.round(scrimFor(bg, currentTheme()) * 100);
  var advice = scrimAdviceText();
  var themes = [['light', '浅色'], ['dark', '深色'], ['auto', '跟随系统']];
  var sizes = [[84, '小'], [92, '中'], [104, '大']];
  var tabs = [['color', '纯色'], ['gradient', '渐变'], ['image', '图片'], ['video', '视频']];
  /* ---- 各分区标题右侧的「当前配置摘要」：统一取自 secSumTexts() ---- */
  var SUMS = secSumTexts();
  var sumAppearance = SUMS.appearance, sumBg = SUMS.bg, sumSearch = SUMS.search, sumTiles = SUMS.tiles, sumData = SUMS.data;
  var bodyEl = $('#drawerBody');
  var keepTop = bodyEl ? bodyEl.scrollTop : 0;
  var tab = bgTab || bg.type;
  var pane = '';
  if (tab === 'color') {
    var curColor = bgColorOf(bg);
    var custom = Array.isArray(bg.customColors) ? bg.customColors : [];
    pane = `<div class='set-row sub'><span class='set-lb'>预设色</span></div>
      <div class='swatches'>${COLORS.map(function(c){
      return `<button class='sw${curColor === c ? ' on' : ''}' data-bgtype='color' data-val='${c}' style='background:${c}' title='${c}' aria-label='${c}'></button>`;
    }).join('')}</div>
      <div class='set-row'><span class='set-lb'>自定义颜色</span><span class='set-ct'><b class='val' id='bgColorVal'>${curColor.toUpperCase()}</b></span></div>
      <div class='set-row'><span class='set-lb'>取色 / 色值</span><span class='set-ct fluid color-pick'>
        <input type='color' id='bgColorPick' value='${curColor}' title='取色器：拖动即时生效' aria-label='取色器'>
        <input type='text' id='bgColorHex' class='hex-input' value='${curColor}' maxlength='7' spellcheck='false' placeholder='#RRGGBB' title='十六进制色值，如 #1f2937' aria-label='十六进制颜色'>
        <button class='btn sm' data-act='save-color' title='把当前颜色存入「我的色卡」'>存为色卡</button>
      </span></div>
      ${custom.length ? `<div class='set-row'><span class='set-lb'>我的色卡</span><span class='set-ct'><b class='val'>${custom.length} 个</b></span></div>
      <div class='swatches custom'>${custom.map(function(c, i){
        return `<span class='sw-wrap'><button class='sw${curColor === c ? ' on' : ''}' data-bgcolorcustom='${i}' style='background:${c}' title='${c}' aria-label='自定义色 ${c}'></button><button class='sw-del' data-delcolorcustom='${i}' title='删除这个色卡' aria-label='删除色卡'>×</button></span>`;
      }).join('')}</div>` : ''}
      <p class='tip'>取色器拖动、或直接输入十六进制色值，背景都会实时生效并自动保存。切到「渐变」再切回来，这里的颜色仍然保留。</p>`;
  } else if (tab === 'gradient') {
    var g = gradOf(bg);
    var cssNow = gradCssOf(g);
    pane = `<div class='grad-preview' id='gradPreview' style='background:${cssNow}' aria-label='当前渐变预览'></div>
      <div class='set-row sub'><span class='set-lb'>渐变模板</span></div>
      <div class='swatches'>${GRAD_TEMPLATES.map(function(t, i){
        var tc = gradCssOf(t);
        return `<button class='sw${cssNow === tc ? ' on' : ''}' data-gradtpl='${i}' style='background:${tc}' title='${t.name}' aria-label='${t.name}'></button>`;
      }).join('')}</div>
      <div class='set-row'><span class='set-lb'>渐变方向</span><span class='set-ct fluid'>
        <input type='range' id='gradAngle' min='0' max='360' step='1' value='${g.angle}' title='角度 0~360' aria-label='渐变角度'>
        <b class='val' id='gradAngleVal'>${g.angle}°</b></span></div>
      <div class='seg-block'><div class='seg seg-quick'>${GRAD_QUICK.map(function(q){
        return `<button class='seg-btn${g.angle === q[0] ? ' on' : ''}' data-gradquick='${q[0]}' title='${q[0]}°'>${q[1]}</button>`;
      }).join('')}</div></div>
      <div class='set-row sub'><span class='set-lb'>色标（${g.stops.length}/6）</span><span class='set-note'>拖动或用数值精确调整位置</span></div>
      <div class='stop-list'>${g.stops.map(function(s, i){
        return `<div class='stop-row' data-stoprow='${i}'>
          <input type='color' class='stop-c' data-stopi='${i}' value='${s.c}' title='色标 ${i + 1} 颜色' aria-label='色标 ${i + 1} 颜色'>
          <input type='range' class='stop-p' data-stopi='${i}' min='0' max='100' step='1' value='${Math.round(s.p)}' title='色标 ${i + 1} 位置' aria-label='色标 ${i + 1} 位置'>
          <input type='number' class='stop-num' data-stopi='${i}' min='0' max='100' step='1' value='${Math.round(s.p)}' aria-label='色标 ${i + 1} 位置百分比'>
          <span class='stop-pct'>%</span>
          <button class='stop-del' data-delstop='${i}'${g.stops.length <= 2 ? ' disabled' : ''} title='${g.stops.length <= 2 ? '至少保留 2 个色标' : '删除这个色标'}' aria-label='删除色标 ${i + 1}'>×</button>
        </div>`;
      }).join('')}</div>
      <div class='stop-acts'>
        <button class='btn sm' data-act='add-stop'${g.stops.length >= 6 ? ' disabled' : ''} title='${g.stops.length >= 6 ? '最多 6 个色标' : '在最宽间隔处插入一个混色色标'}'>添加色标</button>
        <button class='btn sm' data-act='reverse-grad' title='颜色顺序与位置整体反向'>一键反向</button>
      </div>
      <p class='tip' style='margin:12px 0 0'>色标按位置百分比自动排序后生效，改位置会立即重排；拖动色标位置或改颜色都会实时预览并保存。切到「纯色」再切回来，这套渐变仍然保留。</p>`;
  } else if (tab === 'image') {
    var hasImg = bg.type === 'image' && !!bg.value;
    pane = `<p class='tip'>${hasImg ? '当前使用本地图片作为背景，仅保存在本机浏览器，不会上传网络。' : '选择一张本地图片作为背景，仅保存在本机浏览器，不会上传网络。'}</p>
      <button class='btn block${hasImg ? '' : ' primary'}' data-act='pick-image'><svg class='ic'><use href='#i-upload'></use></svg>${hasImg ? '更换背景图片' : '选择本地图片'}</button>`;
  } else {
    var hasVid = bg.type === 'video' && !!bg.value;
    pane = `<p class='tip'>${hasVid ? '当前使用本地视频作为背景，自动静音循环播放。' : '选择一段本地视频作为背景，建议 60MB 以内的短视频。'}</p>
      <button class='btn block${hasVid ? '' : ' primary'}' data-act='pick-video'><svg class='ic'><use href='#i-upload'></use></svg>${hasVid ? '更换背景视频' : '选择本地视频'}</button>`;
  }
  /* ---- 显示方式与自由变换：仅在「图片 / 视频」分页且已选素材时出现 ---- */
  var isMediaNow = (bg.type === 'image' || bg.type === 'video') && !!bg.value && tab === bg.type;
  var fitNow = bgFitOf(bg);
  var pxNow = Math.round(bgPxOf(bg)), pyNow = Math.round(bgPyOf(bg)), zoomNow = Math.round(bgZoomOf(bg) * 100);
  var FIT_TIP = {};
  BG_FITS.forEach(function(f){ FIT_TIP[f[0]] = f[2]; });
  var fitList = BG_FITS.filter(function(f){ return !(bg.type === 'video' && f[0] === 'tile'); });
  var pctTxt = function(v){ return (v > 0 ? '+' : '') + v + '%'; };
  var viewHtml = isMediaNow ? `
      <div class='set-row sub'><span class='set-lb'>显示方式</span></div>
      <div class='set-row'><span class='set-lb'>填充模式</span><span class='set-ct seg-ct'><div class='seg'>${fitList.map(function(f){
        return `<button class='seg-btn${fitNow === f[0] ? ' on' : ''}' data-bgfit='${f[0]}' title='${f[2]}'>${f[1]}</button>`;
      }).join('')}</div></span></div>
      <p class='tip'>${FIT_TIP[fitNow]}${bg.type === 'video' ? '（视频不支持平铺）' : ''}</p>
      <div class='set-row'><span class='set-lb'>水平偏移 X</span><span class='set-ct fluid'>
        <input type='range' id='bgPx' min='-50' max='50' step='1' value='${pxNow}' aria-label='水平偏移'>
        <b class='val' id='bgPxVal'>${pctTxt(pxNow)}</b>
        <button class='bg-view-reset' data-bgviewk='px' title='重置为 0%'>重置</button></span></div>
      <div class='set-row'><span class='set-lb'>垂直偏移 Y</span><span class='set-ct fluid'>
        <input type='range' id='bgPy' min='-50' max='50' step='1' value='${pyNow}' aria-label='垂直偏移'>
        <b class='val' id='bgPyVal'>${pctTxt(pyNow)}</b>
        <button class='bg-view-reset' data-bgviewk='py' title='重置为 0%'>重置</button></span></div>
      <div class='set-row'><span class='set-lb'>缩放 Z</span><span class='set-ct fluid'>
        <input type='range' id='bgZoom' min='100' max='300' step='1' value='${zoomNow}' aria-label='缩放比例'>
        <b class='val' id='bgZoomVal'>${zoomNow}%</b>
        <button class='bg-view-reset' data-bgviewk='zoom' title='重置为 100%'>重置</button></span></div>
      <div class='set-row'><span class='set-lb'>水平镜像</span><span class='set-ct'><div class='switch${bg.flipX === true ? ' on' : ''}' id='bgFlipX' role='switch' aria-checked='${bg.flipX === true}' tabindex='0'></div></span></div>
      <div class='set-row'><span class='set-lb'>垂直镜像</span><span class='set-ct'><div class='switch${bg.flipY === true ? ' on' : ''}' id='bgFlipY' role='switch' aria-checked='${bg.flipY === true}' tabindex='0'></div></span></div>
      <p class='tip'>偏移与缩放实时生效；文字自动反色按变换后屏幕上实际可见的区域重新取样，不会因偏移、放大或镜像而错位。</p>
      <button class='btn block' data-act='reset-bg-view'><svg class='ic'><use href='#i-reset'></use></svg>恢复默认显示（填满 · 无偏移 · 100% · 不镜像）</button>` : '';
  /* ---- 搜索分区：与原版一致的引擎全集（分组卡片）+ 自定义引擎增删改 ---- */
  var curEng = engineOf();
  var engSetCards = ENGINE_GROUPS.map(function(g){
    var list = ENGINES.filter(function(e){ return engineGroupOf(e) === g.key; });
    if (!list.length) return '';
    return "<div class='engine-group'><div class='engine-group-title'>" + esc(g.label) + "</div><div class='engine-grid'>" +
      list.map(function(e){
        var on = state.search === e.id;
        return "<button class='eng-unit" + (on ? ' on' : '') + "' type='button' data-engset='" + esc(e.id) + "' aria-pressed='" + (on ? 'true' : 'false') + "'>" +
          "<span class='" + engIconWrapClass(e) + "'" + engIconWrapAttr(e) + ">" + engIconInner(e) + "</span>" +
          "<span class='eng-nm'>" + esc(e.name) + "</span>" +
          "<svg class='ic eng-tick' aria-hidden='true'><use href='#i-check'></use></svg>" +
        "</button>";
      }).join('') + "</div></div>";
  }).join('');
  var engMgrRows = customEngineList().map(function(c){
    var e = engById(c.id) || { id: c.id, name: c.name || c.id, url: c.url || '', icon: c.icon || '', group: c.group || 'search', custom: true };
    return "<div class='eng-mgr' data-engrow='" + esc(c.id) + "'>" +
      "<div class='eng-mgr-hd'><span class='" + engIconWrapClass(e) + "'" + engIconWrapAttr(e) + ">" + engIconInner(e) + "</span>" +
      "<b>" + esc(c.name || c.id) + "</b>" + (state.search === c.id ? "<i class='eng-mgr-cur'>当前使用</i>" : '') + "</div>" +
      "<div class='eng-mgr-row'>" +
      "<input class='eng-in' data-engid='" + esc(c.id) + "' data-engfield='name' value='" + esc(c.name || '') + "' placeholder='名称' title='名称，例如：知乎' aria-label='引擎名称'>" +
      "<input class='eng-in' data-engid='" + esc(c.id) + "' data-engfield='url' value='" + esc(c.url || '') + "' placeholder='地址含 %s' title='搜索地址，必须含 %s，例如：https://www.zhihu.com/search?q=%s' aria-label='搜索地址'>" +
      "<input class='eng-in' data-engid='" + esc(c.id) + "' data-engfield='icon' value='" + esc(c.icon || '') + "' placeholder='图标（选填）' title='图标 URL（选填，留空自动抓取域名图标）' aria-label='图标地址'>" +
      "<button class='eng-mgr-del' type='button' data-engdel='" + esc(c.id) + "' title='删除该自定义引擎（需连点两次确认）' aria-label='删除该自定义引擎'><svg class='ic'><use href='#i-trash'></use></svg></button>" +
      "</div>" +
      "<div class='eng-grp'>" + ENGINE_GROUPS.map(function(g){
        return "<button class='seg-btn" + ((c.group || 'search') === g.key ? ' on' : '') + "' type='button' data-enggrp='" + esc(c.id) + "' data-enggrpval='" + g.key + "'>" + g.label + "</button>";
      }).join('') + "</div></div>";
  }).join('');
  var engNewForm = "<div class='eng-mgr' data-engnew='1'>" +
    "<div class='eng-mgr-hd'><b>新增自定义引擎</b></div>" +
    "<div class='eng-mgr-row'>" +
    "<input class='eng-in' data-engnewfield='name' placeholder='名称' title='名称，例如：知乎' aria-label='新引擎名称'>" +
    "<input class='eng-in' data-engnewfield='url' placeholder='地址含 %s' title='搜索地址，必须含 %s，例如：https://www.zhihu.com/search?q=%s' aria-label='新引擎搜索地址'>" +
    "<input class='eng-in' data-engnewfield='icon' placeholder='图标（选填）' title='图标 URL（选填，留空自动抓取域名图标）' aria-label='新引擎图标地址'>" +
    "<span class='eng-mgr-ph' aria-hidden='true'></span>" +
    "</div>" +
    "<div class='eng-grp'>" + ENGINE_GROUPS.map(function(g){
      return "<button class='seg-btn" + (engNewGroup === g.key ? ' on' : '') + "' type='button' data-engnewgrp='" + g.key + "'>" + g.label + "</button>";
    }).join('') + "</div>" +
    "<button class='btn' type='button' data-engadd='1'><svg class='ic'><use href='#i-plus'></use></svg>添加并加入下拉</button></div>";
  /* 搜索建议（历史记录 + 联想词）：与搜索栏下方那条折叠窗口一一对应，开关/动作即时落盘 */
  var sugHisN = (state.searchHistory || []).length;
  var sugSettingsHtml =
    "<div class='set-row sub'><span class='set-lb'>搜索建议</span></div>" +
    "<div class='set-row'><span class='set-lb'>联想词</span><span class='set-ct'><div class='switch" + (state.showSearchSuggestion ? ' on' : '') + "' id='sugSw' role='switch' aria-checked='" + state.showSearchSuggestion + "' tabindex='0'></div></span></div>" +
    "<p class='tip'>输入时在搜索栏下方展开联想词（取 Bing 开放建议接口，断网或 file:// 直开时回落为历史匹配），最多 " + SUG_MAX_ROWS + " 条。</p>" +
    "<div class='set-row'><span class='set-lb'>历史搜索记录</span><span class='set-ct'><div class='switch" + (state.showSearchHistory ? ' on' : '') + "' id='hisSw' role='switch' aria-checked='" + state.showSearchHistory + "' tabindex='0'></div></span></div>" +
    "<p class='tip'>记录最近 " + HIS_MAX_ROWS + " 条搜索词（去重、最新在前）；当前 <b>" + sugHisN + "</b> 条。</p>" +
    "<div class='set-row'><span class='set-lb'>选中建议后</span><span class='set-ct seg-ct'><div class='seg'>" + [['direct', '直接搜索'], ['fill', '仅填入']].map(function(o){
      return "<button class='seg-btn" + (state.suggestionAction === o[0] ? ' on' : '') + "' type='button' data-sugact='" + o[0] + "'>" + o[1] + "</button>";
    }).join('') + "</div></span></div>" +
    "<p class='tip'>直接搜索＝点中或按 Enter / Tab 即跳转；仅填入＝只把词填进输入框，等你再按回车。</p>" +
    "<button class='btn block' type='button' data-sugact='clear'><svg class='ic'><use href='#i-trash'></use></svg>清空历史搜索记录</button>";
  /* V1.3.7 导航行为：新标签页自动聚焦搜索框 + 搜索栏输入网址直接进入（两个开关默认开启、即时落盘，
     绑定见 js/v137.js 的 bindSwitches；state 里对应 autoFocusSearch / autoOpenUrl） */
  var navSettingsHtml =
    "<div class='set-row sub'><span class='set-lb'>导航行为</span></div>" +
    "<div class='set-row'><span class='set-lb'>打开即聚焦搜索框</span><span class='set-ct'><div class='switch" + (state.autoFocusSearch !== false ? ' on' : '') + "' id='focusSw' role='switch' aria-checked='" + (state.autoFocusSearch !== false) + "' tabindex='0'></div></span></div>" +
    "<p class='tip'>Chrome 会把新标签页的焦点留在地址栏，光标进不了搜索框。开启后新标签页会先用 <code>chrome.tabs.create</code> 打开带 <code>direct=1</code> 的普通标签页并自动替换当前页（该页不再递归替换），普通标签页可正常聚焦，替换瞬间会有一帧闪跳。以 <code>file://</code> 直接打开、或浏览器未提供 <code>chrome.tabs</code> 时自动降级为直接聚焦，不报错。</p>" +
    "<div class='set-row'><span class='set-lb'>网址直接打开</span><span class='set-ct'><div class='switch" + (state.autoOpenUrl !== false ? ' on' : '') + "' id='urlSw' role='switch' aria-checked='" + (state.autoOpenUrl !== false) + "' tabindex='0'></div></span></div>" +
    "<p class='tip'>搜索栏输入的内容判定为网址时，在新标签页直接打开该站点（未写协议自动补 <code>https://</code>），不送搜索引擎。判定较严格：含空格、顶级域不在常用白名单、后缀像文件（如 <code>.pdf</code> / <code>.txt</code>）、端口非法一律仍按搜索处理；<code>localhost</code> 与合法 IPv4 可直接访问。关闭后恢复旧行为：<code>a.xx</code> 形式一律补 <code>https://</code> 打开。</p>";
  bodyEl.innerHTML =
    secWrap('appearance', '外观', sumAppearance, `
      <div class='set-row'><span class='set-lb'>主题</span><span class='set-ct seg-ct'><div class='seg'>${themes.map(function(t){
        return `<button class='seg-btn${state.theme === t[0] ? ' on' : ''}' data-theme-val='${t[0]}'>${t[1]}</button>`;
      }).join('')}</div></span></div>
      <div class='set-row'><span class='set-lb'>磁贴大小</span><span class='set-ct seg-ct'><div class='seg'>${sizes.map(function(t){
        return `<button class='seg-btn${state.tile === t[0] ? ' on' : ''}' data-tile-size='${t[0]}'>${t[1]}</button>`;
      }).join('')}</div></span></div>
      <div class='set-row'><span class='set-lb'>自动反色</span><span class='set-ct'><div class='switch${state.autoInk ? ' on' : ''}' id='inkSw' role='switch' aria-checked='${state.autoInk}' tabindex='0'></div></span></div>
      <p class='tip'>按背景明暗自动选择深色或浅色文字，保证任意背景下都清晰可读；关闭后使用上方主题的固定配色。</p>
    `) +
    secWrap('bg', '背景', sumBg, `
      <div class='set-row'><span class='set-lb'>背景类型</span><span class='set-ct seg-ct'><div class='seg'>${tabs.map(function(t){
        return `<button class='seg-btn${tab === t[0] ? ' on' : ''}' data-bgtab='${t[0]}'>${t[1]}</button>`;
      }).join('')}</div></span></div>
      ${pane}
      ${viewHtml}
      <div class='set-row'><span class='set-lb'>遮罩强度</span><span class='set-ct fluid'>
        <input type='range' id='scrimRange' min='0' max='70' step='1' value='${scrim}' aria-label='遮罩强度'>
        <b class='val' id='scrimVal'>${scrim}%</b></span></div>
      <p class='tip'>遮罩用于压暗或提亮背景，保证文字始终清晰可读；设为 0 即完全不加遮罩。</p>
      <p class='tip scrim-advice' id='scrimAdvice'${advice ? '' : ' hidden'}>${advice}</p>
      <button class='btn block' data-act='reset-bg'><svg class='ic'><use href='#i-reset'></use></svg>恢复默认白色背景</button>
    `) +
    secWrap('tiles', '磁贴', sumTiles, `
      <div class='set-row'><span class='set-lb'>自由排版模式</span><span class='set-ct'><div class='switch${state.freeLayout ? ' on' : ''}' id='freeSw' role='switch' aria-checked='${state.freeLayout}' title='自由排版模式（只影响磁贴能否任意摆放）' tabindex='0'></div></span></div>
      <p class='tip'>开启后磁贴可<b>任意摆放</b>：直接拖动磁贴改变位置，位置会<b>永久固定</b>，系统不会自动重排、不会紧凑归位；仅在放大磁贴时，被挡住的相邻磁贴会向下让位。关闭后磁贴回到等宽自动排布（网格流式排列）。</p>
      <p class='tip'>尺寸调整与开关无关：<b>任意模式下按住 Ctrl 拖动磁贴</b>即可按 9×9 网格放大或缩小；自由排版下调整尺寸时磁贴自身位置保持不变，放大时挡路的相邻磁贴会自动向下让位，不会被压住。</p>
      <button class='btn block' data-act='pack-layout' title='仅在自由排版模式可用，点击后需确认'><svg class='ic'><use href='#i-grid'></use></svg>整理本分类布局</button>
      <div class='set-row'><span class='set-lb'>显示网站图标</span><span class='set-ct'><div class='switch${state.favicon ? ' on' : ''}' id='faviconSw' role='switch' aria-checked='${state.favicon}' tabindex='0'></div></span></div>
      <p class='tip'>自动获取网站图标并缓存到本地，再次打开直接读缓存、离线也能显示；获取失败时回退为字母图标。</p>
      <button class='btn block' data-act='clear-ico'><svg class='ic'><use href='#i-trash'></use></svg>清空图标缓存</button>
    `) +
    secWrap('search', '搜索', sumSearch, `
      <p class='tip'>点击卡片切换搜索引擎，与搜索栏左侧胶囊下拉<b>双向同步</b>；当前：<b>${esc(curEng.name)}</b>，关键词按该引擎地址模板里的 <code>%s</code> 编码后拼接。</p>
      <div class='eng-set'>${engSetCards}</div>
      <div class='set-row'><span class='set-lb'>自定义引擎</span><span class='set-ct'><b class='val'>${customEngineList().length} 个</b></span></div>
      <p class='tip'>与原版一致：地址模板必须包含 %s，关键词经 encodeURIComponent 编码后替换；新增后立即出现在上方分组与搜索栏下拉中，修改即时保存。</p>
      ${engMgrRows}
      ${engNewForm}
      ${sugSettingsHtml}
      ${navSettingsHtml}
    `) +
    secWrap('data', '数据', sumData, `
      <div class='data-btns'>
        <button class='btn' data-act='import-bookmark' title='扩展环境下直接读取浏览器书签树，普通打开时导入浏览器导出的 bookmarks.html'><svg class='ic'><use href='#i-bookmark'></use></svg>导入浏览器书签</button>
        <button class='btn' data-act='export'><svg class='ic'><use href='#i-download'></use></svg>导出配置</button>
        <button class='btn' data-act='import-json'><svg class='ic'><use href='#i-upload'></use></svg>导入配置</button>
        <button class='btn' data-act='import-preset'><svg class='ic'><use href='#i-grid'></use></svg>导入热门网站预设包</button>
        <button class='btn danger' data-act='reset-all'><svg class='ic'><use href='#i-trash'></use></svg>清空数据</button>
      </div>
      <p class='tip'>导出的 JSON 兼容 BinixOvO Tab Pro 方案格式，可直接在 Pro 中导入；导入时兼容 Pro 方案与本页旧版配置。</p><p class='tip'>预设包含搜索引擎、AI、视频、社交、开发、设计、学习、工具、购物、音乐、资讯等分类，可一键导入并自动归类。</p><p class='tip'>导入浏览器书签会自动适配环境：以扩展（MV3）方式运行时直接读取整棵书签树并可选导入范围；双击文件普通打开时，请选择浏览器「导出书签」生成的 HTML。导入前会先显示预览（分类数 / 书签数 / 重复跳过数），默认只合并、不清空现有磁贴。</p>
    `);
  bindEngineIconFallback(bodyEl); /* 设置面板里的引擎图标：加载成功隐藏徽章、失败回退徽章 */
  /* 重绘后静默恢复各分区折叠状态（不重播动画），并保持面板原有滚动位置 */
  SEC_IDS.forEach(function(id){ secApply(id, isSecOpen(id), false); });
  if (bodyEl && keepTop) bodyEl.scrollTop = keepTop;
}

/* ================= search / clock ================= */
function doSearch(){
  var q = $('#q').value.trim();
  if (!q) return;
  /* V1.3.7：输入内容判定为网址时直接打开该站点（设置抽屉「网址直接打开」可关闭）。
     判定用严格版 isLikelyUrl（js/v137.js：已知 TLD 白名单 + 文件后缀黑名单 + 端口 / localhost / 严格 IPv4），
     含空格、后缀像文件名（.pdf / .txt 等）、未知顶级域一律仍按搜索处理；未写协议补 https://。
     网址直开不记搜索历史，但仍走与普通搜索同一条收口路径（联想层 + 引擎下拉一起收掉） */
  if (state.autoOpenUrl !== false && typeof isLikelyUrl === 'function' && isLikelyUrl(q)) {
    if (typeof closeSuggestions === 'function') closeSuggestions(false);
    if (typeof closeEngineMenu === 'function') closeEngineMenu(false);
    var target = (/^https?:\/\//i.test(q) ? q : 'https://' + q);
    var win = null;
    try { win = window.open(target, '_blank'); } catch (e) { win = null; }
    /* 弹窗被拦截（返回 null）时退回当前页打开，绝不给用户「按了回车没反应」 */
    if (!win) location.href = target;
    return;
  }
  /* 先记账再跳转：历史搜索记录与联想词上报同一条路径（回车 / 放大镜 / 建议项选中都走这里），
     跳转本身会离开页面，所以落盘必须在 location.href 之前完成 */
  if (typeof pushSearchHistory === 'function') pushSearchHistory(q);
  /* 提交即收口：建议面板与引擎下拉都要收掉。原来只关建议面板，引擎下拉靠 pointerdown 兜底，
     键盘 / 程序化提交时会残留，栏体也就会停在拼合态（v1.0.2 收口一致性补强） */
  if (typeof closeSuggestions === 'function') closeSuggestions(false);
  if (typeof closeEngineMenu === 'function') closeEngineMenu(false);
  if (/^(https?:\/\/|file:|about:)/i.test(q)) { location.href = q; return; }
  /* 宽松兜底（"a.xx" 一律补 https）只在「网址直接打开」关闭时保留，开启时由上面的严格判定独占，
     否则 .pdf / .txt 这类文件名会被这条宽松规则抢走，与开关语义冲突 */
  if (state.autoOpenUrl === false && !/\s/.test(q) && /^[^\s/]+\.[^\s/]{2,}(\/.*)?$/.test(q)) { location.href = 'https://' + q; return; }
  var tpl = engineUrl() || ENGINE_BUILTINS[0].url;
  /* 与原版 doSearch 一致：encodeURIComponent 后全局替换 %s（模板里出现多个 %s 也都能替换） */
  location.href = tpl.replace(/%s/g, encodeURIComponent(q));
}
/* 引擎切换入口统一走搜索栏左侧下拉（openEngineMenu / bindEngineUI 见上方 search 区块） */

function tick(){
  var d = new Date();
  var h = d.getHours(), m = d.getMinutes();
  $('#clock').textContent = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  var week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  $('#dateLine').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + week;
  var g = h < 5 ? '夜深了' : h < 9 ? '早上好' : h < 12 ? '上午好' : h < 14 ? '中午好' : h < 18 ? '下午好' : h < 23 ? '晚上好' : '夜深了';
  $('#greet').textContent = g;
}

/* ---- 折叠交互绑定：点击标题行 / Tab+Enter / 空格 / 头部「全部展开·全部收起」 ---- */
function bindSecUI(){
  var body = document.getElementById('drawerBody');
  if (body && !body.__secBound) {
    body.__secBound = true;
    body.addEventListener('click', function(e){
      var t = e.target;
      var hd = t && t.closest ? t.closest('.set-hd') : null;
      if (!hd || !body.contains(hd)) return;
      var sec = hd.closest ? hd.closest('section.set-sec') : null;
      if (!sec) return;
      e.preventDefault();
      secToggle(sec.getAttribute('data-sec'), true);
    });
    body.addEventListener('keydown', function(e){
      var t = e.target;
      var hd = t && t.closest ? t.closest('.set-hd') : null;
      if (!hd) return;
      var k = e.key;
      if (k === 'Enter' || k === ' ' || k === 'Spacebar' || e.keyCode === 13 || e.keyCode === 32) {
        e.preventDefault();
        var sec = hd.closest ? hd.closest('section.set-sec') : null;
        if (sec) secToggle(sec.getAttribute('data-sec'), true);
      }
    });
  }
  var ea = document.getElementById('secExpandAll');
  if (ea && !ea.__secBound) { ea.__secBound = true; ea.addEventListener('click', function(){ secSetAll(true); }); }
  var ec = document.getElementById('secCollapseAll');
  if (ec && !ec.__secBound) { ec.__secBound = true; ec.addEventListener('click', function(){ secSetAll(false); }); }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindSecUI);
else bindSecUI();

/* ---- 命名空间登记（便于调试与外部扩展） ---- */
window.Binix = window.Binix || {};
window.Binix.ui = { ENGINES: function(){ return ENGINES; }, ENGINE_BUILTINS: ENGINE_BUILTINS, ENGINE_GROUPS: ENGINE_GROUPS, rebuildEngines: rebuildEngines, migrateEngines: migrateEngines, engineOf: engineOf, engById: engById, clearEngIconCache: clearEngIconCache, engIcoPrewarm: engIcoPrewarm, engIcoFetchOne: engIcoFetchOne, engIcoState: function(){ return { ok: Object.keys(engIco.ok).length, fail: Object.keys(engIco.fail).length, nofx: Object.keys(engIco.nofx).length, at: engIcoAt }; }, bindEngineIconFallback: bindEngineIconFallback, applyTheme: applyTheme, applyTileSize: applyTileSize, renderSettings: renderSettings, engineUrl: engineUrl, syncEngineBtn: syncEngineBtn, doSearch: doSearch, openEngineMenu: openEngineMenu, bindEngineUI: bindEngineUI, closeEngineMenu: closeEngineMenu, engineIsOpen: engineIsOpen, setEngine: setEngine, tick: tick, secToggle: secToggle, secSetAll: secSetAll, secApply: secApply, isSecOpen: isSecOpen, secState: secState, secRefresh: secRefresh, secSumTexts: secSumTexts, scrimAdviceText: scrimAdviceText, syncScrimAdvice: syncScrimAdvice, secReset: function(){ secOpen = null; try { localStorage.removeItem(LS_SEC); } catch (e) {} }, LS_SEC: LS_SEC, SEC_IDS: SEC_IDS };
/* 搜索建议（历史记录 + 联想词）对外只读接口：供自检脚本与后续扩展读取状态，不改变行为 */
window.Binix.ui.sug = {
  open: openSuggestions, close: closeSuggestions, render: renderSuggestions, isOpen: suggestionsOpen, avail: sugAvail,
  items: function(){ return sugItems.slice(); }, idx: function(){ return sugIdx; },
  push: pushSearchHistory, remove: removeSearchHistory, clear: clearSearchHistory, mirror: mirrorSugKeys,
  cache: function(){ return sugCache; }, failCache: function(){ return sugFail; },
  max: { sug: SUG_MAX_ROWS, his: HIS_MAX_ROWS, failTtl: SUG_FAIL_TTL, timeout: SUG_TIMEOUT, delay: SUG_FETCH_DELAY },
  endpoint: SUG_ENDPOINT,
  channel: function(){ return sugIsExt() ? 'fetch' : 'jsonp'; },
  endpoints: { fetch: SUG_ENDPOINT_FETCH, jsonp: SUG_ENDPOINT_JSONP }
};

/* ================= 启动初始化（脚本末尾，此时 storage.js 的 state 已就绪） =================
 * 1) 读回图标缓存状态（成功=已缓存 dataURL / 失败=直接上徽章，不再发请求）
 * 2) 归一化引擎清单：内置 18 个 + 自定义引擎，处理旧数据迁移与未知 id 回落默认引擎 */
engIcoLoad();
if (typeof state !== 'undefined' && state) {
  migrateEngines();
  try { save(); } catch (e) {}
}
/* 3) 空闲期把未缓存 / 已超期的引擎图标补齐为 dataURL：此后每次刷新都零网络请求 */
try {
  var engIcoKick = function(){
    try { engIcoPrewarm(); } catch (e) {}
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(engIcoKick, { timeout: 2500 });
  else setTimeout(engIcoKick, 900);
} catch (e) {}
