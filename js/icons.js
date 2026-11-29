/* BinixOvO Tab · js/icons.js —— 职责：网站图标：多源候选（Xinac 优先）、抓取校验、并发调度、IndexedDB/localStorage 缓存、磁贴图标回填
 * 依赖：core.js, storage.js ｜ 暴露：window.Binix.icons */

var ICO_PREFIX = 'ico:';
var LS_ICO = 'binixovo.ico.';
var LS_ICOU = 'binixovo.icourl.';
var LS_ICOFAIL = 'binixovo.icofail.';      /* 失败主机短期记忆：跨刷新保留，避免每次刷新都重试失败站点 */
var LS_ICO_V = 'v2:';                      /* localStorage 值版本前缀：'v2:'+JSON{v,t,u}；旧版为裸 dataURL，自动迁移 */
var ICO_TTL = 30 * 24 * 3600 * 1000;       /* 图标缓存有效期：命中即零请求；超期只在后台静默换新，不影响首帧 */
var ICO_FAIL_TTL = 6 * 3600 * 1000;        /* 抓取失败记忆时长 */
var ICO_MAX = 5;
var icoAt = {};                            /* host -> 缓存写入时间戳（判断有效期） */
var icoMem = {};
var icoUrl = {};
var icoJobs = {};
var icoQueue = [];
var icoActive = 0;
var icoPaused = false;            /* 兼容旧语义：暂停网络抓取（现在由 icoPausedUntil 控制时长） */
var icoPausedUntil = 0;           /* 网络抓取暂停截止时间戳；0 表示未暂停，避免"一次失败整场会话失效" */
var ICO_PAUSE_MS = 30000;         /* 失败熔断时长：到期后自动恢复重试 */
var ICO_RETRY_MS = 45000;         /* 失败占位（null）的冷却时长，到期允许重新尝试 */
var icoNullAt = {};               /* host -> 失败时间戳，用于冷却判断 */
var icoFailStreak = 0;
var icoGen = 0;
var icoCtls = {};
function icoPauseFor(ms){
  icoPaused = true;
  icoPausedUntil = Date.now() + (ms || ICO_PAUSE_MS);
}
function icoUnpause(){
  icoPaused = false;
  icoPausedUntil = 0;
}
function icoPausedNow(){
  if (!icoPaused) return false;
  if (icoPausedUntil && Date.now() >= icoPausedUntil) { icoUnpause(); icoFailStreak = 0; return false; }
  return true;
}
function icoInCooldown(host){
  var t = icoNullAt[host] || 0;
  return !!(t && Date.now() - t < ICO_RETRY_MS);
}
/* ---------------- localStorage 键索引（性能优化点） ----------------
 * 启动阶段 icoLoadLocal / icoFailLoad / icoLoadUrl 各自完整遍历一遍 localStorage，
 * 而每轮遍历的每次迭代都要调 length + key(i) 两个 API，键数量随图标缓存线性增长
 * （每个站点会留下 ico / icourl / icofail 若干键），站点上百时就是上千次同步调用，
 * 三次遍历拿到的还是同一批键。这里改为「单遍扫描 + 缓存复用」：三处读取共享一次遍历。
 * 任何写键操作都会调用 icoScanDirty() 让缓存失效，下次读取重新扫描，
 * 因此读到的内容与旧实现逐键遍历的结果完全一致。 */
var icoScanCache = null;
function icoScanDirty(){ icoScanCache = null; }
function icoScan(){
  if (icoScanCache) return icoScanCache;
  var all = [], urls = [], fails = [];
  try {
    for (var i = 0, n = localStorage.length; i < n; i++) {
      var k = localStorage.key(i);
      if (!k || k.indexOf(LS_ICO) !== 0) continue;
      all.push(k);                                  /* 与旧 icoLsKeys 一致：ico / icourl / icofail 三种前缀都算 */
      if (k.indexOf(LS_ICOU) === 0) urls.push(k);
      else if (k.indexOf(LS_ICOFAIL) === 0) fails.push(k);
    }
  } catch (e) {}
  icoScanCache = { all: all, urls: urls, fails: fails };
  return icoScanCache;
}
function icoLsKeys(){
  return icoScan().all.slice();
}
function icoLsSet(host, u){
  var packed = LS_ICO_V + JSON.stringify({ v: 2, t: Date.now(), u: u });
  try { localStorage.setItem(LS_ICO + host, packed); icoScanDirty(); return true; }
  catch (e) {
    /* 配额不足：丢掉这一条镜像，功能由 IndexedDB 兜底，绝不抛未捕获异常 */
    try { localStorage.removeItem(LS_ICO + host); } catch (e2) {}
    icoScanDirty();
    return false;
  }
}
/* 读取一条 localStorage 镜像：v2 结构返回 {u,t}；旧版裸 dataURL 返回 {u,t:0}（等待升级） */
function icoLsRead(host){
  try {
    var raw = localStorage.getItem(LS_ICO + host);
    if (!raw) return null;
    /* v2 结构：'v2:'+JSON{v,t,u}（icoLsSet 写入的格式，必须优先识别，
     * 否则同步回填拿不到任何数据，首帧会退化成异步 IDB 回填 → 出现字母占位帧） */
    if (raw.indexOf(LS_ICO_V) === 0) {
      var o = JSON.parse(raw.slice(LS_ICO_V.length));
      if (o && o.v === 2 && typeof o.u === 'string' && o.u.indexOf('data:') === 0) return { u: o.u, t: +o.t || 0 };
      return null;
    }
    /* 兼容早期无前缀的 JSON 写法和裸 dataURL 旧值，读到后由 icoLoadLocal 迁移为 v2 */
    if (raw.charAt(0) === '{') {
      var o2 = JSON.parse(raw);
      if (o2 && o2.v === 2 && typeof o2.u === 'string' && o2.u.indexOf('data:') === 0) return { u: o2.u, t: +o2.t || 0 };
      return null;
    }
    if (raw.indexOf('data:') === 0) return { u: raw, t: 0 };
  } catch (e) {}
  return null;
}
/* 失败记忆（跨刷新）：只记时间戳，不记图片；过期自动失效 */
function icoFailLoad(){
  try {
    var keys = icoScan().fails;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var h = k.slice(LS_ICOFAIL.length);
      var t = parseInt(localStorage.getItem(k), 10) || 0;
      if (h && t && Date.now() - t < ICO_FAIL_TTL) icoNullAt[h] = t;
    }
  } catch (e) {}
}
function icoFailSet(host, t){
  if (!host) return;
  icoNullAt[host] = t || Date.now();
  try { localStorage.setItem(LS_ICOFAIL + host, String(icoNullAt[host])); icoScanDirty(); } catch (e) {}
}
function icoFailClear(host){
  delete icoNullAt[host];
  try { localStorage.removeItem(LS_ICOFAIL + host); icoScanDirty(); } catch (e) {}
}
function icoStale(host){
  var t = icoAt[host] || 0;
  return !t || (Date.now() - t > ICO_TTL);
}
function icoFailKnown(host){
  return host in icoNullAt && icoInCooldown(host);
}
/* 静默换新：只走网络并把结果落缓存，不碰已有 DOM，因此不会产生任何「换图闪烁」；
 * 失败时保留旧缓存不动（不像 icoGet 那样把 icoMem 置 null），下次刷新仍是秒出 */
function icoRefreshSilent(host){
  if (!host || icoJobs[host] || icoPausedNow() || navigator.onLine === false) return;
  var g = icoGen;
  icoJobs[host] = icoQueueRun(function(){
    var list = icoCandidates(host), i = 0;
    function step(){
      if (g !== icoGen || !state.favicon) return Promise.resolve(null);
      if (i >= list.length) return Promise.resolve(null);
      var url = list[i++];
      return icoFetch(url).then(function(u){
        return icoVerify(u).then(function(ok){ return ok ? u : step(); });
      }, function(){ return step(); });
    }
    return step();
  }).then(function(u){
    delete icoJobs[host];
    if (u && u !== icoMem[host]) icoSave(host, u);
    return u;
  }, function(){ delete icoJobs[host]; return null; });
}
function icoLsDel(host){
  try { localStorage.removeItem(LS_ICO + host); icoScanDirty(); } catch (e) {}
}
function icoLoadLocal(){
  /* 同步恢复（在首次 renderGrid 之前执行）：命中即直出 dataURL，首帧就有图标、不发网络、不淡入 */
  icoLsKeys().forEach(function(k){
    var h = k.slice(LS_ICO.length);
    if (!h || icoMem[h]) return;
    var r = icoLsRead(h);
    if (!r) return;
    icoMem[h] = r.u;
    if (r.t) icoAt[h] = r.t;
    else { icoLsSet(h, r.u); icoAt[h] = Date.now(); }   /* 旧结构自动迁移为带时间戳的 v2 */
  });
  icoFailLoad();
}
function icoUrlKeys(){
  return icoScan().urls.slice();
}
function icoUrlSet(host, u){
  icoUrl[host] = u;
  try { localStorage.setItem(LS_ICOU + host, u); icoScanDirty(); } catch (e) {}
}
function icoUrlDel(host){
  try { localStorage.removeItem(LS_ICOU + host); icoScanDirty(); } catch (e) {}
}
function icoLoadUrl(){
  icoUrlKeys().forEach(function(k){
    var h = k.slice(LS_ICOU.length);
    if (!h || icoUrl[h]) return;
    try { var v = localStorage.getItem(k); if (v) icoUrl[h] = v; } catch (e) {}
  });
}
/* 空闲切片工具：把一批同步写操作拆到多个空闲帧里做，避免一次性长时间占用主线程 */
function icoIdle(fn){
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 500 });
  else setTimeout(fn, 16);
}
function icoLoadDB(){
  return IDB.entries(ICO_PREFIX).then(function(map){
    var keys = Object.keys(map || {});
    if (!keys.length) { icoApplyGrid(); return null; }
    /* 回填镜像分帧执行（每帧 8 条）：站点较多时，一次性同步写几十上百条 localStorage
     * 会让主线程长时间不可交互（首屏点击、滚动都要排队）。分帧后总工作量不变，
     * 只是把长任务切成若干短任务，回填完成后照旧触发一次 icoApplyGrid()。 */
    var i = 0;
    function slice(){
      var end = Math.min(keys.length, i + 8);
      for (; i < end; i++) {
        var k = keys[i];
        var h = k.slice(ICO_PREFIX.length);
        if (!h || !map[k] || icoMem[h]) continue;
        icoMem[h] = map[k];
        icoAt[h] = Date.now();
        icoLsSet(h, map[k]);    /* 回填 localStorage 镜像：下次刷新可同步上屏，不再等异步 IDB */
      }
      if (i < keys.length) { icoIdle(slice); return; }
      icoApplyGrid();
    }
    slice();
    return null;
  }).catch(function(){ return null; });
}
function icoSave(host, u){
  icoMem[host] = u;
  icoAt[host] = Date.now();
  icoFailClear(host);
  delete icoUrl[host];
  icoUrlDel(host);
  icoLsSet(host, u);            /* 同步镜像先落地：保证下次刷新首帧即出图（IDB 是异步的，赶不上首帧） */
  return IDB.put(ICO_PREFIX + host, u).catch(function(){ return null; });
}
function icoDrop(host){
  delete icoMem[host];
  delete icoUrl[host];
  delete icoAt[host];
  icoFailClear(host);
  icoUrlDel(host);
  delete icoJobs[host];
  icoLsDel(host);
  return IDB.del(ICO_PREFIX + host).catch(function(){ return null; });
}
function icoClearAll(){
  icoMem = {};
  icoUrl = {};
  icoJobs = {};
  icoAt = {};
  icoNullAt = {};
  icoLsKeys().forEach(function(k){ try { localStorage.removeItem(k); } catch (e) {} });
  icoUrlKeys().forEach(function(k){ try { localStorage.removeItem(k); } catch (e) {} });
  try {
    var fk = [];
    for (var i = 0; i < localStorage.length; i++) {
      var kk = localStorage.key(i);
      if (kk && kk.indexOf(LS_ICOFAIL) === 0) fk.push(kk);
    }
    fk.forEach(function(k){ try { localStorage.removeItem(k); } catch (e) {} });
  } catch (e) {}
  return IDB.keys().then(function(keys){
    var list = (keys || []).filter(function(k){ return String(k).indexOf(ICO_PREFIX) === 0; });
    return Promise.all(list.map(function(k){ return IDB.del(k).catch(function(){ return null; }); }));
  }).catch(function(){ return null; });
}
function icoQueueRun(task){
  return new Promise(function(res, rej){
    icoQueue.push({ t: task, res: res, rej: rej });
    icoPump();
  });
}
function icoPump(){
  while (icoActive < ICO_MAX && icoQueue.length) {
    (function(job){
      icoActive++;
      var done = function(){ icoActive--; icoPump(); };
      job.t().then(function(v){ done(); job.res(v); }, function(e){ done(); job.rej(e); });
    })(icoQueue.shift());
  }
}
/* 图标源配置（换源只改这里）：按序尝试 1 Xinac（带 CORS，可 fetch 转 dataURL 落库缓存，首选）→
 * 2 DuckDuckGo → 3 Google s2 → 4 站点根 /favicon.ico（多无 CORS，仅 <img> 直显兜底）；全失败回退首字母色块 */
var ICO_XINAC = 'https://api.xinac.net/icon/?url=';
var ICO_PROVIDERS = [
  function(host){ return ICO_XINAC + encodeURIComponent('https://' + host + '/'); },
  function(host){ return 'https://icons.duckduckgo.com/ip3/' + host + '.ico'; },
  function(host){ return 'https://www.google.com/s2/favicons?sz=128&domain=' + host; },
  function(host){ return 'https://' + host + '/favicon.ico'; }
];
function icoCandidates(host){
  /* 允许运行时覆盖：window.Binix.iconProviders = [fn(host), ...] */
  var src = (window.Binix && window.Binix.iconProviders) ? window.Binix.iconProviders : ICO_PROVIDERS;
  var out = [];
  for (var i = 0; i < src.length; i++) {
    try { var u = src[i](host); if (u) out.push(u); } catch (e) {}
  }
  return out;
}
function icoFetch(url){
  var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var opt = { mode: 'cors', credentials: 'omit' };
  if (ctl) { opt.signal = ctl.signal; icoCtls[url] = ctl; }
  var timer = setTimeout(function(){ if (ctl) { try { ctl.abort(); } catch (e) {} } }, 7000);
  function end(){ clearTimeout(timer); if (ctl && icoCtls[url] === ctl) delete icoCtls[url]; }
  return fetch(url, opt).then(function(r){
    if (!r || !r.ok) throw new Error('http');
    return r.blob().then(function(b){
      if (!b || b.size < 40 || b.size > 512 * 1024) throw new Error('size');
      return blobToDataURL(b);
    });
  }).then(function(u){ end(); return u; }, function(e){ end(); throw e; });
}
function icoVerify(dataUrl){
  return new Promise(function(res){
    var im = new Image();
    var t = setTimeout(function(){ im.onload = null; im.onerror = null; res(false); }, 4500);
    im.onload = function(){ clearTimeout(t); res(im.naturalWidth >= 8); };
    im.onerror = function(){ clearTimeout(t); res(false); };
    im.src = dataUrl;
  });
}
function icoGet(host, force){
  if (!host) return Promise.resolve(null);
  if (!force && host in icoMem) {
    if (icoMem[host]) return Promise.resolve(icoMem[host]);
    /* 失败占位：冷却期内直接返回，冷却结束后允许重试，避免一次失败整场会话失效 */
    if (icoInCooldown(host)) return Promise.resolve(null);
    delete icoMem[host];
  }
  if (icoJobs[host]) return icoJobs[host];
  var p = icoQueueRun(function(){
    var list = icoCandidates(host), i = 0;
    var g = icoGen;
    function step(){
      if (g !== icoGen || !state.favicon) return Promise.resolve(null);
      if (i >= list.length) return Promise.resolve(null);
      var url = list[i++];
      return icoFetch(url).then(function(u){
        return icoVerify(u).then(function(ok){ return ok ? u : step(); });
      }, function(){ return step(); });
    }
    return step();
  }).then(function(u){
    delete icoJobs[host];
    if (u) { icoFailStreak = 0; icoSave(host, u); }
    else {
      icoMem[host] = null;
      icoFailSet(host);
      icoFailStreak++;
      if (icoFailStreak >= 8) icoPauseFor(ICO_PAUSE_MS);
    }
    return u;
  }, function(){
    delete icoJobs[host];
    icoMem[host] = null;
    icoFailSet(host);
    icoFailStreak++;
    if (icoFailStreak >= 8) icoPauseFor(ICO_PAUSE_MS);
    return null;
  });
  icoJobs[host] = p;
  return p;
}
function icoImg(el){
  var img = el.querySelector('img');
  if (!img) {
    img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    try { img.referrerPolicy = 'no-referrer'; } catch (e) {}
    el.appendChild(img);
  }
  return img;
}
function icoSetTile(el, src, remote){
  if (!el) return;
  if (!state.favicon) return;
  /* 幂等保护：同一地址且已经解码完成时直接返回，绝不再设置一次 src。
   * 重复设置 src 会重新走解码/（必要时）重新请求，右键菜单等重绘场景下就表现为图标闪一下。 */
  var prev = el.querySelector('img');
  if (prev && prev.getAttribute('src') === src && prev.complete && prev.naturalWidth > 0) {
    el.setAttribute('data-done', '1');
    el.classList.add('has-img');
    el.removeAttribute('data-wait');
    if (!remote) { el.setAttribute('data-local', '1'); el.removeAttribute('data-remote'); }
    return;
  }
  /* 已经本地化（dataURL 上屏）的磁贴：任何来源都不再覆盖，避免本地图标被换回网络地址 */
  if (el.getAttribute('data-local') === '1') return;
  /* 已上屏的远程图标：同地址直接复用；换成本地 dataURL 属于「升级」，允许覆盖且不产生请求 */
  var isLocalSrc = src.slice(0, 5) === 'data:';
  if (!isLocalSrc && el.getAttribute('data-done') === '1') return;
  if (remote && el.getAttribute('data-remote') === src) return;
  el.setAttribute('data-done', '1');
  if (remote) el.setAttribute('data-remote', src); else el.removeAttribute('data-remote');
  var img = icoImg(el);
  img.onload = function(){
    if (img.naturalWidth > 0) {
      el.classList.add('has-img');
      el.removeAttribute('data-wait');
      if (!remote) el.setAttribute('data-local', '1');
    }
  };
  img.onerror = function(){
    if (remote) {
      /* 远程图标不可用（域名无 favicon 或离线）：退回字母色块；清掉完成标记，
       * 让后续重新渲染的节点仍可重试（由 icoInCooldown 控制频率，不会打爆网络） */
      img.onload = null;
      img.onerror = null;
      if (img.parentNode) img.remove();
      el.classList.remove('has-img');
      el.removeAttribute('data-remote');
      el.removeAttribute('data-done');
      el.removeAttribute('data-wait');
      return;
    }
    if (img.parentNode) img.remove();
    el.classList.remove('has-img');
    el.removeAttribute('data-done');
    el.removeAttribute('data-local');
  };
  img.src = src;
  if (remote) {
    /* 远程地址：已在浏览器缓存中则同步判定，避免切换分类后出现空白帧 */
    if (img.complete && img.naturalWidth > 0) { el.classList.add('has-img'); el.removeAttribute('data-wait'); }
  } else {
    /* 本地缓存（dataURL）上屏：打上 data-local，此后不再被任何远程地址覆盖，重绘也不产生网络请求 */
    el.setAttribute('data-local', '1');
    el.classList.add('has-img');
  }
}
function icoTileSet(host, src, remote){
  $$('.tile-ico', $('#grid')).forEach(function(el){
    if (el.getAttribute('data-h') === host) icoSetTile(el, src, remote);
  });
}
/* 跨域限制下无法读取字节的站点：用 <img> 直接引用图标地址，至少联网时可显示 */
function icoProbeRemote(host){
  if (host in icoUrl) {
    if (icoUrl[host]) return Promise.resolve(icoUrl[host]);
    if (icoInCooldown(host)) return Promise.resolve(null);
    delete icoUrl[host];
  }
  if (icoJobs['r:' + host]) return icoJobs['r:' + host];
  var p = icoQueueRun(function(){
    var list = icoCandidates(host), i = 0;
    var g = icoGen;
    return new Promise(function(res){
      function step(){
        if (g !== icoGen || !state.favicon) return res(null);
        if (i >= list.length) return res(null);
        var url = list[i++];
        icoVerify(url).then(function(ok){ if (ok) res(url); else step(); });
      }
      step();
    });
  }).then(function(u){
    delete icoJobs['r:' + host];
    if (u) { icoFailStreak = 0; icoUrlSet(host, u); }
    else {
      icoUrl[host] = null;
      icoNullAt[host] = Date.now();
      icoFailStreak++;
      if (icoFailStreak >= 8) icoPauseFor(ICO_PAUSE_MS);
    }
    return u;
  }, function(){ delete icoJobs['r:' + host]; icoNullAt[host] = Date.now(); return null; });
  icoJobs['r:' + host] = p;
  return p;
}
function icoAbortAll(){
  /* 关闭「显示网站图标」：清空待办队列、中止在途请求、取消延迟启动，确保零 favicon 网络请求 */
  icoGen++;
  icoPauseFor(ICO_PAUSE_MS);
  /* 丢弃待办任务时必须让它们的 Promise 落地，否则挂起的回调会留下 data-wait 节点 */
  var icoDropped = icoQueue.slice();
  icoQueue.length = 0;
  icoDropped.forEach(function(j){ try { j.res(null); } catch (e) {} });
  icoJobs = {};
  if (icoStartTimer) { clearTimeout(icoStartTimer); icoStartTimer = 0; }
  for (var k in icoCtls) {
    if (!Object.prototype.hasOwnProperty.call(icoCtls, k)) continue;
    try { icoCtls[k].abort(); } catch (e) {}
  }
  icoCtls = {};
}
function icoResume(){
  /* 重新启用图标：解除暂停、清空失败计数与失效缓存占位 */
  icoUnpause();
  icoFailStreak = 0;
  icoNullAt = {};
  Object.keys(icoMem).forEach(function(k){ if (icoMem[k] === null) delete icoMem[k]; });
  Object.keys(icoUrl).forEach(function(k){ if (icoUrl[k] === null) delete icoUrl[k]; });
}
/* 同步图标回填：只用本地缓存（内存表），不发起任何网络请求。
 * 在 renderGrid 重建 DOM 后同帧调用 —— 只要 host 缓存过，切换分类即刻显示，不出现空白帧。 */
function icoApplyCached(){
  if (!state.favicon) return;
  var grid = $('#grid');
  if (!grid) return;
  var tiles = $$('.tile-ico', grid);
  for (var i = 0; i < tiles.length; i++) {
    var el = tiles[i];
    var host = el.getAttribute('data-h') || '';
    if (!host) continue;
    if (el.getAttribute('data-local') === '1' || el.getAttribute('data-wait') === '1') continue;
    /* 有本地缓存就直接上屏：即便当前显示的是远程图标，也升级为 dataURL，
     * 保证之后任何重绘（含右键菜单弹出）都不会再去请求 favicon。 */
    if (icoMem[host]) { icoSetTile(el, icoMem[host]); continue; }
    if (el.getAttribute('data-done') === '1') continue;
    if (icoUrl[host]) icoSetTile(el, icoUrl[host], true);
  }
}
/* 命中率：可见磁贴中已有本地图标缓存（dataURL 或已校验在线地址）的比例。
 * 用于「热刷新不播放入场动画」判定——命中缓存即刻呈现，不做任何淡入。 */
function icoWarmRatio(list){
  if (!list || !list.length) return 0;
  var hit = 0;
  for (var i = 0; i < list.length; i++) {
    var h = '';
    try { h = (typeof hostOf === 'function' ? hostOf(list[i].url) : '') || ''; } catch (e) { h = ''; }
    if (h && (icoMem[h] || icoUrl[h])) hit++;
  }
  return hit / list.length;
}
function icoApplyTile(el, net){
  var host = el.getAttribute('data-h') || '';
  if (!state.favicon || !host) return;
  if (el.getAttribute('data-local') === '1' || el.getAttribute('data-wait') === '1') return;
  /* 1) dataURL 缓存命中：直接上屏，零网络零等待（当前若是远程图标，就地升级为本地图标） */
  if (icoMem[host]) { icoSetTile(el, icoMem[host]); return; }
  /* 已有图标上屏（远程直显）：等缓存到位再升级，不重复探测 */
  if (el.getAttribute('data-done') === '1') return;
  /* 2) 在线地址缓存命中：先上屏，再在后台把它转成 dataURL 永久缓存 */
  if (icoUrl[host]) {
    icoSetTile(el, icoUrl[host], true);
    if (net !== false && !icoPausedNow()) {
      icoGet(host).then(function(u){ if (u) icoTileSet(host, u); }, function(){});
    }
    return;
  }
  /* 3) 未命中才算网络阶段 */
  if (net === false) return;
  if (icoPausedNow()) return;
  if (icoInCooldown(host)) return;
  el.setAttribute('data-wait', '1');
  var gen = icoGen;
  var clearWait = function(){
    $$('.tile-ico', $('#grid')).forEach(function(x){
      if (x.getAttribute('data-h') === host) x.removeAttribute('data-wait');
    });
  };
  /* 先用 <img> 探测直显地址（不受跨域限制，命中即刻上屏），blob 缓存后台尽力而为 */
  icoProbeRemote(host).then(function(ru){
    if (gen !== icoGen || !state.favicon) { clearWait(); return; }
    if (!ru) { clearWait(); return; }
    /* 按 host 定位当前文档中真实存在的节点，而不是闭包里的旧 DOM */
    icoTileSet(host, ru, true);
    icoGet(host).then(function(u){
      /* 后台把远程直显地址换成 dataURL：之后任何重绘都是本地图片，零请求 */
      if (u) icoTileSet(host, u);
      clearWait();
    }, clearWait);
  }, clearWait);
}
var icoStartTimer = 0;
function icoApplyGrid(){
  /* 分两步：① 同步回填缓存（切分类后立即可见）；② 空闲后再跑网络补抓，避免拖慢首屏 */
  if (!state.favicon) return;
  icoApplyCached();
  if (navigator.onLine === false) return;
  if (document.hidden) return;
  if (icoPausedNow()) return;
  if (icoStartTimer) { clearTimeout(icoStartTimer); }
  icoStartTimer = setTimeout(function(){
    icoStartTimer = 0;
    icoApplyGridNow();
  }, 160);
}
function icoApplyGridNow(){
  if (!state.favicon) return;
  if (navigator.onLine === false) return;
  if (icoPausedNow()) return;
  $$('.tile-ico', $('#grid')).forEach(function(el){
    try {
      var host = el.getAttribute('data-h') || '';
      if (!host) return;
      /* 已本地化的磁贴：零请求零改动，直接跳过（右键菜单等重绘场景必须走到这里就返回） */
      if (el.getAttribute('data-local') === '1') return;
      if (icoFailKnown(host)) return;                 /* 失败记忆命中：本次刷新不再发起任何请求 */
      /* 本地缓存到位：升级上屏，不发网络；仅在超过有效期时后台静默换新（不动机 DOM，下次渲染才生效） */
      if (icoMem[host]) {
        icoApplyTile(el, true);
        if (icoStale(host)) icoRefreshSilent(host);
        return;
      }
      /* 仅在线地址可用（跨域无法落库）：已上屏，但继续尝试转 dataURL 以便下次秒出 */
      if (icoUrl[host] && el.getAttribute('data-done') === '1') {
        icoGet(host).then(function(u){ if (u) icoTileSet(host, u); }, function(){});
        return;
      }
      icoApplyTile(el, true);
    } catch (e) {}
  });
}
function refreshIcon(l){
  var host = hostOf(l.url);
  if (!host) { toast('该磁贴没有可识别的域名'); return; }
  icoUnpause();
  icoFailStreak = 0;
  icoFailClear(host);
  toast('正在刷新图标…');
  icoDrop(host).then(function(){
    $$('.tile-ico', $('#grid')).forEach(function(el){
      if (el.getAttribute('data-h') !== host) return;
      var img = el.querySelector('img');
      if (img) img.remove();
      el.classList.remove('has-img');
      el.removeAttribute('data-done');
      el.removeAttribute('data-local');
      el.removeAttribute('data-wait');
    });
    return icoGet(host, true);
  }).then(function(u){
    if (u) { icoTileSet(host, u); toast('图标已刷新'); return null; }
    return icoProbeRemote(host).then(function(ru){
      if (ru) { icoTileSet(host, ru, true); toast('已切换为在线图标（受跨域限制未缓存）'); }
      else toast('未获取到图标，已使用字母图标');
    });
  });
}
function clearIconCache(){
  /* 先短暂暂停，避免清理过程中在途请求把旧图标又写回缓存 */
  icoPauseFor(ICO_PAUSE_MS);
  icoFailStreak = 0;
  icoClearAll().then(function(){
    $$('.tile-ico', $('#grid')).forEach(function(el){
      var img = el.querySelector('img');
      if (img) img.remove();
      el.classList.remove('has-img');
      el.removeAttribute('data-done');
      el.removeAttribute('data-local');
      el.removeAttribute('data-wait');
    });
    toast('图标缓存已清空');
    /* 用户主动清空 = 明确要求重建：解除暂停并立刻重新抓取，无需刷新页面 */
    icoUnpause();
    if (state.favicon && navigator.onLine !== false) icoApplyGrid();
  });
}

/* ---- 命名空间登记（便于调试与外部扩展） ---- */
window.Binix = window.Binix || {};
window.Binix.icons = { icoCandidates: icoCandidates, icoFetch: icoFetch, icoGet: icoGet, icoApplyTile: icoApplyTile, icoApplyGrid: icoApplyGrid, icoApplyCached: icoApplyCached, icoTileSet: icoTileSet, icoProbeRemote: icoProbeRemote, refreshIcon: refreshIcon, clearIconCache: clearIconCache, icoClearAll: icoClearAll, icoSave: icoSave, icoWarmRatio: icoWarmRatio };

