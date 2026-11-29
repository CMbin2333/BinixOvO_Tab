/* BinixOvO Tab · js/v137.js —— V1.3.7
 * 依赖：core.js（toast）｜storage.js（state / save）｜ui.js（renderSettings，仅在开关切换后重绘）
 * 暴露：window.Binix.v137 = { isLikelyUrl, isValidHost, focusSearch, autoFocusSearch,
 *                            replaceTab, closeSelfTab, bindSwitches, KNOWN_TLDS, NON_WEB_EXT }
 *
 * 本文件只做三件事，不触碰既有渲染 / 拖拽 / 搜索主流程：
 *   1) 新标签页打开后自动聚焦搜索框：扩展环境下用 chrome.tabs.create 打开带 direct=1 的同页再关闭原页，
 *      绕过 Chrome 对 chrome_url_overrides 新标签页的焦点限制；direct=1 页只聚焦、不再递归创建；
 *      chrome.tabs 不可用或 file:// 直开时降级为直接 focus()，全程 try/catch 不抛错。
 *   2) 搜索栏网址判定：移植 Pro 4.3.8 的 isValidHost / isLikelyUrl（TLD 白名单 + 文件后缀黑名单 +
 *      端口 / localhost / 严格 IPv4 校验）。判定入口由 ui.js 的 doSearch 前置调用（见 ui.js V1.3.7 注释）。
 *   3) 设置抽屉「导航行为」两个开关（#focusSw / #urlSw）的委托绑定与落盘。 */

/* ================= 一、网址判定（移植 Pro 4.3.8） ================= */
/* 知名顶级域白名单：只有命中这里才信任为网址，避免把「关键词.xyz 之类」误判成网址 */
var KNOWN_TLDS = {
  'com':1,'net':1,'org':1,'gov':1,'edu':1,'info':1,'biz':1,'name':1,'pro':1,
  'io':1,'co':1,'ai':1,'me':1,'tv':1,'cc':1,'xyz':1,'top':1,'vip':1,'shop':1,
  'online':1,'site':1,'fun':1,'app':1,'dev':1,'tech':1,'club':1,'wang':1,'red':1,
  'group':1,'gs':1,'link':1,'live':1,'today':1,'news':1,'store':1,'space':1,
  'cloud':1,'world':1,'work':1,'run':1,'email':1,'blog':1,'art':1,'photo':1,
  'video':1,'social':1,'finance':1,'center':1,'design':1,'network':1,'games':1,
  'game':1,'media':1,'life':1,'icu':1,'fyi':1,'team':1,'gold':1,'guru':1,
  'cn':1,'hk':1,'tw':1,'sg':1,'jp':1,'kr':1,'us':1,'uk':1,'ca':1,'au':1,
  'de':1,'fr':1,'ru':1,'it':1,'es':1,'nl':1,'se':1,'in':1,'br':1,'mx':1,
  'th':1,'vn':1,'my':1,'ph':1,'id':1,'tr':1,'ua':1,'pl':1,'ch':1,'at':1,
  'be':1,'ie':1,'za':1,'nz':1,'fi':1,'no':1,'dk':1,'gr':1,'pt':1,'il':1
};
/* 文件 / 非网站后缀黑名单：命中即判为搜索（用户多半想搜这个文件名） */
var NON_WEB_EXT = {
  'txt':1,'exe':1,'pdf':1,'mp3':1,'mp4':1,'avi':1,'mkv':1,'mov':1,'wmv':1,
  'flv':1,'wav':1,'flac':1,'ogg':1,'jpg':1,'jpeg':1,'png':1,'gif':1,'bmp':1,
  'svg':1,'webp':1,'ico':1,'ttf':1,'otf':1,'woff':1,'woff2':1,'html':1,'htm':1,
  'css':1,'js':1,'json':1,'xml':1,'csv':1,'log':1,'ini':1,'cfg':1,'conf':1,
  'dll':1,'sys':1,'py':1,'java':1,'cpp':1,'cs':1,'php':1,'aspx':1,'jsp':1,
  'bat':1,'cmd':1,'sh':1,'ps1':1,'apk':1,'ipa':1,'deb':1,'rpm':1,'iso':1,
  'img':1,'zip':1,'rar':1,'7z':1,'tar':1,'gz':1,'db':1,'sql':1,'md':1,'bak':1,
  'tmp':1,'dat':1,'dmg':1,'pkg':1,'rtf':1,'doc':1,'docx':1,'xls':1,'xlsx':1,
  'ppt':1,'pptx':1,'odt':1,'ods':1,'msg':1,'eml':1
};
/* 校验纯主机名（不含协议 / 端口 / 路径）：段合法、TLD 纯字母 2-6 位、白名单内为网址、黑名单内为搜索 */
function isValidHost(host){
  if (!host || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(host)) return false;
  var segs = host.toLowerCase().split('.');
  if (segs.length < 2) return false;
  var last = segs[segs.length - 1];
  if (!/^[a-z]{2,6}$/i.test(last)) return false;   /* TLD 段必须纯字母 2-6 位 */
  if (KNOWN_TLDS[last]) return true;               /* 知名顶级域 → 信任为网址 */
  if (NON_WEB_EXT[last]) return false;             /* 文件 / 非网站后缀 → 当搜索 */
  return false;                                    /* 未知 TLD → 保守当搜索 */
}
function isLikelyUrl(input){
  if (!input || typeof input !== 'string') return false;
  var t = input.trim();
  if (!t || t.length > 2048 || /\s/.test(t)) return false;   /* 含空白一律视为搜索 */
  /* 剥离协议前缀（仅支持 http / https） */
  var core = /^https?:\/\//i.test(t) ? t.replace(/^https?:\/\//i, '') : t;
  if (!core) return false;
  /* 分离端口、路径 / 查询 → 得主机候选 */
  var hostPort = core.split(/[\/?#]/)[0];
  if (!hostPort) return false;
  var portIdx = hostPort.indexOf(':');
  var host = portIdx >= 0 ? hostPort.slice(0, portIdx) : hostPort;
  var portStr = portIdx >= 0 ? hostPort.slice(portIdx + 1) : '';
  host = host.replace(/\.+$/, '');
  /* 端口校验：必须是 1-5 位数字且 ≤65535 */
  if (portStr && (portStr.length > 5 || !/^\d+$/.test(portStr) || Number(portStr) > 65535)) return false;
  /* localhost（含自定义端口）：常见本地调试地址，直接放行 */
  if (/^localhost$/i.test(host)) return true;
  /* 严格 IPv4：每段 0-255 */
  if (/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i.test(host)) {
    var ip = host.split('.');
    for (var i = 0; i < 4; i++) {
      if (Number(ip[i]) > 255) return false;
    }
    return true;
  }
  return isValidHost(host);
}
/* 补协议：未写 http/https 的统一补 https:// */
function normalizeUrl(u){
  var s = String(u == null ? '' : u).trim();
  if (!s) return '';
  return /^https?:\/\//i.test(s) ? s : 'https://' + s;
}

/* ================= 二、新标签页自动聚焦搜索框 ================= */
var DIRECT_FLAG = 'direct=1';       /* 替换后的普通标签页参数：带它即不再递归创建 */
var replacing = false;              /* 防重入：同一文档内只发起一次替换 */

function hasTabsApi(){
  return (typeof chrome !== 'undefined') && !!chrome.tabs && typeof chrome.tabs.create === 'function';
}
/* 是否在扩展环境里运行（file:// 双击打开时 protocol 是 file:，此时不能建标签页） */
function inExtEnv(){
  var p = location.protocol;
  return p === 'chrome-extension:' || p === 'moz-extension:' || p === 'safari-web-extension:';
}
function isDirectTab(){
  return /[?&]direct=1(&|$)/.test(location.search || '');
}
/* 聚焦搜索框：空输入时顺手收起历史联想面板，避免新标签页首屏被下拉遮住 */
function focusSearch(){
  var q = document.getElementById('q');
  if (!q) return false;
  try { q.focus({ preventScroll: true }); }
  catch (e) {
    try { q.focus(); } catch (e2) { return false; }
  }
  try {
    if (!String(q.value || '').trim() && typeof suggestionsOpen === 'function'
        && suggestionsOpen() && typeof closeSuggestions === 'function') closeSuggestions(false);
  } catch (e) {}
  return document.activeElement === q;
}
/* 关闭本页：优先 window.close()（Pro 4.3.8 同款），被浏览器忽略时用 chrome.tabs.remove 兜底，
 * 保证用户不会看到「原新标签页 + 替换页」两个标签页。只在替换成功后调用一次。 */
function closeSelfTab(){
  var closed = false;
  try { window.close(); } catch (e) {}
  try { closed = window.closed === true; } catch (e) {}
  if (closed) return;
  setTimeout(function(){
    try {
      if (!chrome.tabs || typeof chrome.tabs.getCurrent !== 'function') return;
      chrome.tabs.getCurrent(function(tab){
        try {
          if (chrome.runtime && chrome.runtime.lastError) return;
          if (tab && typeof tab.id === 'number' && typeof chrome.tabs.remove === 'function') chrome.tabs.remove(tab.id);
        } catch (e) {}
      });
    } catch (e) {}
  }, 1200);
}
/* 用 chrome.tabs.create 打开带 direct=1 的同页替换本页 */
function replaceTab(){
  if (replacing) return false;
  replacing = true;
  var url = 'index.html?' + DIRECT_FLAG;
  try {
    if (chrome.runtime && typeof chrome.runtime.getURL === 'function') url = chrome.runtime.getURL(url);
  } catch (e) {}
  function fallback(){ replacing = false; focusSearch(); }
  try {
    chrome.tabs.create({ url: url, active: true }, function(){
      var err = null;
      try { err = (chrome.runtime && chrome.runtime.lastError) || null; } catch (e) {}
      if (err) { fallback(); return; }
      closeSelfTab();
    });
  } catch (e) { fallback(); return false; }
  return true;
}
/* 入口：按开关与环境决定「替换」「聚焦」或「什么都不做」 */
function autoFocusSearch(){
  if (state.autoFocusSearch === false) return false;   /* 开关关闭：保持旧版行为，不抢焦点 */
  var ok = false;
  function run(){ ok = focusSearch(); }
  if (isDirectTab()) { run(); return ok; }             /* 替换后的普通标签页：直接聚焦 */
  if (hasTabsApi() && inExtEnv()) return replaceTab(); /* 扩展新标签页：替换成普通标签页 */
  run();                                               /* file:// 或无 chrome.tabs：降级为直接聚焦 */
  return ok;
}
/* 聚焦排到首帧之后（布局与字体就绪），再补一次 120ms 的兜底重试，
 * 避免别处的初始化（渲染、抽屉尺寸、联想层定位）把焦点抢走 */
function focusLater(){
  var tick = 0;
  function go(){
    focusSearch();
    if (++tick < 2) setTimeout(go, 120);
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function(){ setTimeout(go, 0); });
  else setTimeout(go, 0);
}

/* ================= 三、设置抽屉「导航行为」开关绑定 ================= */
function bindSwitches(){
  var body = document.getElementById('drawerBody');
  if (!body || body.__v137Bound) return;
  body.__v137Bound = true;
  body.addEventListener('click', function(e){
    var t = e.target;
    if (!t || !t.closest) return;
    var sw = t.closest('#focusSw,#urlSw');
    if (!sw) return;
    e.preventDefault();
    e.stopPropagation();
    var key = sw.id === 'focusSw' ? 'autoFocusSearch' : 'autoOpenUrl';
    state[key] = !(state[key] !== false);
    /* 开关是「立刻可验证」的配置项：直接走同步落盘 save.now()，不等 120ms 延迟合并写 */
    try { if (typeof save === 'function' && typeof save.now === 'function') save.now(); else if (typeof save === 'function') save(); }
    catch (err) { try { if (typeof save === 'function') save(); } catch (err2) {} }
    sw.classList.toggle('on', state[key] !== false);
    sw.setAttribute('aria-checked', String(state[key] !== false));
    if (typeof renderSettings === 'function') renderSettings();
    if (typeof toast === 'function') {
      if (key === 'autoFocusSearch') toast(state.autoFocusSearch !== false ? '已开启：新标签页自动聚焦搜索框' : '已关闭：新标签页不再自动聚焦搜索框');
      else toast(state.autoOpenUrl !== false ? '已开启：输入网址直接打开' : '已关闭：输入网址按搜索处理');
    }
  });
}

/* ================= 四、启动 ================= */
(function boot(){
  /* 4.1 自动聚焦：解析阶段立即判定（扩展环境下 window.close 会让本页不再渲染后续内容） */
  var replaced = false;
  try { replaced = autoFocusSearch() === true && hasTabsApi() && inExtEnv() && !isDirectTab(); } catch (e) {}
  /* 4.2 不涉及替换的路径（direct=1 页 / file:// / 无 chrome.tabs / 替换失败）：
   *     首帧后再补一次聚焦，避免初始化时的渲染把解析阶段拿到的焦点抢走 */
  if (!replaced && state.autoFocusSearch !== false) {
    try { focusLater(); } catch (e) {}
  }
  /* 4.3 开关绑定：抽屉可能晚于本文件渲染，用「现在绑 + DOMContentLoaded 再补」双保险。
   *     委托监听挂在 #drawerBody 上，renderSettings() 重写 innerHTML 后依然有效，无需反复绑定 */
  function bind(){ try { bindSwitches(); } catch (e) {} }
  bind();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
})();

window.Binix = window.Binix || {};
window.Binix.v137 = {
  isLikelyUrl: isLikelyUrl,
  isValidHost: isValidHost,
  normalizeUrl: normalizeUrl,
  focusSearch: focusSearch,
  autoFocusSearch: autoFocusSearch,
  replaceTab: replaceTab,
  closeSelfTab: closeSelfTab,
  isDirectTab: isDirectTab,
  hasTabsApi: hasTabsApi,
  bindSwitches: bindSwitches,
  KNOWN_TLDS: KNOWN_TLDS,
  NON_WEB_EXT: NON_WEB_EXT
};
