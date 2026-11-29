/* BinixOvO Tab · js/background.js —— 职责：背景：纯色 / 渐变 / 图片 / 视频、遮罩强度、媒体存储与对象 URL、按背景亮度自动反色
 * 依赖：core.js, storage.js ｜ 暴露：window.Binix.background */

var mediaUrl = null;
var bgTab = null;
function revokeMedia(){
  if (mediaUrl) { URL.revokeObjectURL(mediaUrl); mediaUrl = null; }
}
function blobToDataURL(blob){
  return new Promise(function(res, rej){
    var fr = new FileReader();
    fr.onload = function(){ res(fr.result); };
    fr.onerror = rej;
    fr.readAsDataURL(blob);
  });
}
function storeMedia(blob, kind){
  var key = 'm' + Date.now();
  return IDB.put(key, blob).then(function(){
    return 'media:' + key;
  }).catch(function(err){
    if (kind === 'image' && blob.size < 3 * 1024 * 1024) return blobToDataURL(blob);
    if (kind === 'video' && blob.size < 2 * 1024 * 1024) return blobToDataURL(blob);
    throw err;
  });
}
function lumOf(hex){
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex || '')) return null;
  var h = hex.slice(1);
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  var r = parseInt(h.slice(0, 2), 16) / 255;
  var g = parseInt(h.slice(2, 4), 16) / 255;
  var b = parseInt(h.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/* ================= 纯色 / 渐变 自由定制：数据规整与 CSS 生成 =================
 * 设计：纯色与渐变各自独立记忆在 state.bg.color 与 state.bg.grad 中，
 * 切换背景类型只改 type 与 value，记忆字段不动，因此来回切换不会丢配置；
 * 所有色标操作都经过 gradNorm()（钳位 + 按位置升序），保证「按位置排序生效」。
 */
var GRAD_MIN_STOPS = 2, GRAD_MAX_STOPS = 6;
var DIR_ANGLE = { 'to top': 0, 'to top right': 45, 'to right': 90, 'to bottom right': 135, 'to bottom': 180, 'to bottom left': 225, 'to left': 270, 'to top left': 315 };
function hexNorm(v){
  var s = String(v == null ? '' : v).trim();
  if (!s) return null;
  if (s.charAt(0) !== '#') {
    if (/^([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s)) s = '#' + s;
    else return null;
  }
  var h = s.slice(1);
  if (/^[0-9a-fA-F]{3}$/.test(h)) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return '#' + h.toLowerCase();
}
function colorOk(v){ return hexNorm(v) !== null; }
function mixHex(a, b){
  var x = hexNorm(a) || '#ffffff', y = hexNorm(b) || '#ffffff';
  var out = '#';
  for (var i = 1; i < 7; i += 2) {
    var c = Math.round((parseInt(x.substr(i, 2), 16) + parseInt(y.substr(i, 2), 16)) / 2);
    out += ('0' + c.toString(16)).slice(-2);
  }
  return out;
}
function gradStopNorm(st, i, total){
  var o = st && typeof st === 'object' ? st : {};
  var c = hexNorm(o.c) || hexNorm(o.color) || '#ffffff';
  var raw = (o.p !== undefined ? o.p : o.pos);
  var p = parseFloat(raw);
  if (!isFinite(p)) p = (total <= 1 ? 0 : (i / (total - 1)) * 100);
  p = Math.max(0, Math.min(100, p));
  return { c: c, p: Math.round(p * 10) / 10 };
}
function gradNorm(g){
  var o = g && typeof g === 'object' ? g : {};
  var a = parseFloat(o.angle);
  if (!isFinite(a)) a = 135;
  a = ((a % 360) + 360) % 360;
  var src = Array.isArray(o.stops) ? o.stops : [];
  var out = [];
  for (var i = 0; i < src.length && out.length < GRAD_MAX_STOPS; i++) out.push(gradStopNorm(src[i], i, src.length));
  if (!out.length) out.push({ c: '#eef3ff', p: 0 });
  if (out.length < GRAD_MIN_STOPS) out.push({ c: '#fdfbff', p: 100 });
  /* 按位置升序：色标顺序即视觉顺序，改位置后自动重排生效 */
  out.sort(function(x, y){ return x.p - y.p; });
  return { angle: Math.round(a), stops: out };
}
function gradCssOf(g){
  var n = gradNorm(g), parts = [];
  for (var i = 0; i < n.stops.length; i++) parts.push(n.stops[i].c + ' ' + n.stops[i].p + '%');
  return 'linear-gradient(' + n.angle + 'deg, ' + parts.join(', ') + ')';
}
/* 从旧版 css 字符串反解渐变：角度 + 色标（含无位置标注时的线性插值），解析失败返回 null */
function parseGradCss(css){
  var s = String(css || '');
  if (s.indexOf('gradient') < 0) return null;
  var open = s.indexOf('('), close = s.lastIndexOf(')');
  if (open < 0 || close <= open) return null;
  var inner = s.slice(open + 1, close);
  var segs = [], depth = 0, cur = '';
  for (var i = 0; i < inner.length; i++) {
    var ch = inner.charAt(i);
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { segs.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) segs.push(cur);
  if (!segs.length) return null;
  var ang = 135, start = 0, head = segs[0].trim();
  var m = /^(-?[\d.]+)deg$/.exec(head);
  if (m) { ang = parseFloat(m[1]); start = 1; }
  else if (DIR_ANGLE[head.replace(/\s+/g, ' ').toLowerCase()] !== undefined) { ang = DIR_ANGLE[head.replace(/\s+/g, ' ').toLowerCase()]; start = 1; }
  else if (head.indexOf('gradient') >= 0) { return null; }   /* radial / repeating 等不作为可编辑渐变 */
  var raw = [];
  for (var j = start; j < segs.length; j++) {
    var seg = segs[j].trim();
    if (!seg) continue;
    var hm = /#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/.exec(seg);
    var c = hm ? hexNorm('#' + hm[1]) : null;
    if (!c) continue;
    var pm = /(-?[\d.]+)%/.exec(seg);
    raw.push({ c: c, p: pm ? parseFloat(pm[1]) : null });
  }
  if (!raw.length) return null;
  var n = raw.length;
  for (var k = 0; k < n; k++) {
    if (raw[k].p !== null) continue;
    var prev = null, next = null, pi = -1, ni = -1, q;
    for (q = k - 1; q >= 0; q--) { if (raw[q].p !== null) { prev = raw[q].p; pi = q; break; } }
    for (q = k + 1; q < n; q++) { if (raw[q].p !== null) { next = raw[q].p; ni = q; break; } }
    if (prev === null && next === null) raw[k].p = n <= 1 ? 0 : Math.round(k / (n - 1) * 100);
    else if (prev === null) raw[k].p = 0;
    else if (next === null) raw[k].p = 100;
    else raw[k].p = prev + (next - prev) * ((k - pi) / (ni - pi));
  }
  return gradNorm({ angle: ang, stops: raw });
}
/* 当前生效的渐变配置：优先 state.bg.grad，其次从 value 的 css 反解，最后模板兜底 */
function gradOf(bg){
  bg = bg || (typeof state !== 'undefined' ? state.bg : null) || DEF.bg;
  if (bg.grad && typeof bg.grad === 'object' && Array.isArray(bg.grad.stops) && bg.grad.stops.length) return gradNorm(bg.grad);
  var p = parseGradCss(bg.value);
  if (p) return p;
  return gradNorm(DEF.bg.grad);
}
/* 当前生效的纯色值 */
function bgColorOf(bg){
  bg = bg || (typeof state !== 'undefined' ? state.bg : null) || DEF.bg;
  return hexNorm(bg.color) || hexNorm(bg.value) || '#ffffff';
}
/* 多色渐变综合亮度：按色标位置区间加权平均（权重=区间跨度），
   多色 / 任意角度下都能反映画面实际明暗，供自动反色与遮罩判定使用 */
function gradLumOf(g){
  var st = gradNorm(g).stops;
  if (st.length === 1) { var s0 = lumOf(st[0].c); return s0 === null ? null : s0; }
  var sum = 0, total = 0, all = 0;
  for (var i = 0; i < st.length; i++) { var li = lumOf(st[i].c); if (li !== null) all += li; }
  for (var j = 0; j < st.length - 1; j++) {
    var a = lumOf(st[j].c), b = lumOf(st[j + 1].c);
    if (a === null || b === null) continue;
    var w = Math.max(0.5, st[j + 1].p - st[j].p);   /* 位置重叠时给极小权重，避免该色标被完全忽略 */
    sum += (a + b) / 2 * w; total += w;
  }
  if (total > 0) return sum / total;
  return st.length ? all / st.length : null;
}

/* ================= auto ink (自动反色) ================= */
var mediaLum = null;
var inkTimer = null, inkCanvas = null;
function bgLum(bg){
  bg = bg || DEF.bg;
  if (bg.type === 'color') return lumOf(bgColorOf(bg));
  /* 渐变按色标位置区间加权平均：多色 / 任意角度都反映真实画面明暗，自动反色不会失准 */
  if (bg.type === 'gradient') return gradLumOf(gradOf(bg));
  return typeof mediaLum === 'number' ? mediaLum : null;
}
function effLum(bg, theme){
  bg = bg || DEF.bg;
  var L = bgLum(bg);
  if (L === null) return null;
  /* 深色主题下接近纯白的"默认"背景会压暗成深色填充，避免切主题时整屏刺眼。
   * 但用户显式点过色卡（bg.picked）就按所选颜色原样上屏，否则点白色/浅色色卡会被静默换成深色，
   * 表现为"点了颜色没变"；此时由 inkOf 自动切深色文字保证可读性。 */
  if (theme === 'dark' && bg.type === 'color' && L > 0.8 && !bg.picked) return 0.045;
  var a = scrimFor(bg, theme);
  var sc;
  if (bg.type === 'color' || bg.type === 'gradient') {
    /* 纯色/渐变的遮罩色随填充明暗切换（亮底白纱、暗底黑纱），反色判定必须与屏幕所见一致 */
    sc = L >= 0.5 ? 1 : 0;
  } else {
    sc = theme === 'dark' ? 0 : 1;   /* 浅色主题白色遮罩、深色主题黑色遮罩 */
  }
  return L * (1 - a) + sc * a;
}
function inkOf(L){
  if (L === null) return null;
  var onLightText = (0.86 + 0.05) / (L + 0.05);
  var onDarkText = (L + 0.05) / (0.0126 + 0.05);
  return onLightText >= onDarkText ? 'light' : 'dark';
}
function applyInk(){
  var el = document.documentElement;
  if (!state.autoInk) { el.removeAttribute('data-ink'); return; }
  var mode = inkOf(effLum(state.bg || DEF.bg, currentTheme()));
  if (mode) el.setAttribute('data-ink', mode);
  else el.removeAttribute('data-ink');
}
function stopInkTimer(){ if (inkTimer) { clearInterval(inkTimer); inkTimer = null; } }
/* ================= 显示方式与自由变换（图片 / 视频背景） ================= */
var BG_FITS = [
  ['cover', '填满', '裁剪铺满全屏，不留边（默认）'],
  ['contain', '完整显示', '完整显示不裁剪，四周留边并用背景平均色补齐'],
  ['stretch', '拉伸铺满', '强制拉满全屏，比例不符时会变形'],
  ['tile', '平铺', '按原图尺寸重复平铺，仅图片支持']
];
function bgNum(v, d){ var n = parseFloat(v); return isFinite(n) ? n : d; }
function bgFitOf(bg){
  bg = bg || DEF.bg || {};
  var f = String(bg.fit || 'cover'), ok = false;
  for (var i = 0; i < BG_FITS.length; i++) { if (BG_FITS[i][0] === f) { ok = true; break; } }
  if (!ok) f = 'cover';
  if (bg.type === 'video' && f === 'tile') f = 'cover';   /* 视频不支持平铺 */
  return f;
}
function bgPxOf(bg){ bg = bg || DEF.bg || {}; return Math.max(-50, Math.min(50, bgNum(bg.px, 0))); }
function bgPyOf(bg){ bg = bg || DEF.bg || {}; return Math.max(-50, Math.min(50, bgNum(bg.py, 0))); }
function bgZoomOf(bg){ bg = bg || DEF.bg || {}; return Math.max(1, Math.min(3, bgNum(bg.zoom, 1))); }
function bgFlipOf(bg, k){ bg = bg || DEF.bg || {}; return bg[k] === true; }

/* 把显示方式 / 偏移 / 缩放 / 镜像落到 DOM：
 * 偏移用容器尺寸的百分比 translate，缩放与镜像合并成一个 scale，作用在 .bg-media 容器上，
 * 因此 4 种显示方式（含平铺的 background 重复）都能共用同一套变换。 */
var mediaUrlShown = '';
function applyBgView(){
  var bg = state.bg || DEF.bg;
  var wrap = $('#bgMedia'), img = $('#bgImg'), vid = $('#bgVid');
  if (!wrap) return;
  var fit = bgFitOf(bg);
  var px = bgPxOf(bg), py = bgPyOf(bg), zoom = bgZoomOf(bg);
  var fx = bgFlipOf(bg, 'flipX') ? -1 : 1, fy = bgFlipOf(bg, 'flipY') ? -1 : 1;
  /* 注意：html 上使用 data-bg-fit 标记当前显示方式（与设置面板控件上的 data-bgfit 区分，避免选择器/事件委托误命中） */
  document.documentElement.setAttribute('data-bg-fit', fit);
  var isMedia = (bg.type === 'image' || bg.type === 'video') && !!bg.value;
  /* 变换统一作用在媒体元素自身（img/video），.bg-media 容器始终铺满视口且不位移，
   * 这样偏移/缩放后容器仍用 --bg-pad 留边底色填满外露区域，不会露出窗口底层变成黑边 */
  var vw = window.innerWidth || 1280, vh = window.innerHeight || 800;
  if (!isMedia) {
    /* 关键修复：非媒体态必须把 #bgMedia 的底色置空。
     * #bgMedia 与 #bgFill 同为 z-index:0 且 DOM 在后，其不透明底色会把纯色/渐变整块盖住，
     * 表现为"点了色卡 state 变了但屏幕颜色不变" */
    wrap.style.backgroundColor = 'transparent';
    wrap.style.transform = 'none';
    wrap.style.backgroundImage = 'none';
    if (img) { img.style.objectFit = 'cover'; img.style.visibility = ''; img.style.transform = 'none'; }
    if (vid) { vid.style.objectFit = 'cover'; vid.style.visibility = ''; vid.style.transform = 'none'; }
    return;
  }
  /* 媒体态恢复容器底色（--bg-pad 由 sampleMedia 采样写入），避免留边露出窗口底层 */
  wrap.style.backgroundColor = '';
  var dx = px / 100 * vw, dy = py / 100 * vh;
  var tf = 'translate(' + dx + 'px,' + dy + 'px) scale(' + (zoom * fx) + ',' + (zoom * fy) + ')';
  if (fit === 'tile') {
    var nat = (img && img.naturalWidth) ? img.naturalWidth : 0;
    if (nat) {
      var base = Math.max(80, Math.min(nat, vw / 2 - 1));
      wrap.style.backgroundImage = mediaUrlShown ? 'url("' + mediaUrlShown + '")' : 'none';
      wrap.style.backgroundSize = (base * zoom) + 'px auto';
      wrap.style.backgroundPosition = 'calc(50% + ' + dx + 'px) calc(50% + ' + dy + 'px)';
    }
    if (img) { img.style.visibility = 'hidden'; img.style.transform = 'none'; }
    if (vid) { vid.style.visibility = 'hidden'; vid.style.transform = 'none'; }
    wrap.style.transform = 'scale(' + fx + ',' + fy + ')';
    return;
  }
  wrap.style.backgroundImage = 'none';
  wrap.style.backgroundPosition = 'center center';
  wrap.style.transform = 'none';
  var of = fit === 'contain' ? 'contain' : (fit === 'stretch' ? 'fill' : 'cover');
  if (img) { img.style.objectFit = of; img.style.visibility = ''; img.style.transform = tf; }
  if (vid) { vid.style.objectFit = of; vid.style.visibility = ''; vid.style.transform = tf; }
}
/* 按「变换后实际可见区域」反算需要采样的原图矩形，
 * 保证偏移/缩放/镜像后自动反色仍按屏幕真正看到的画面取亮度，不会因取样错位而失效 */
function sampleRegion(el){
  var iw = el.videoWidth || el.naturalWidth || 0, ih = el.videoHeight || el.naturalHeight || 0;
  if (!iw || !ih) return null;
  var bg = state.bg || DEF.bg, fit = bgFitOf(bg);
  if (fit === 'tile') return { sx: 0, sy: 0, sw: iw, sh: ih };   /* 平铺：可见区由整图重复构成，取整图 */
  var vw = Math.max(1, window.innerWidth || 1280), vh = Math.max(1, window.innerHeight || 800);
  var zoom = bgZoomOf(bg);
  var dx = bgPxOf(bg) / 100 * vw, dy = bgPyOf(bg) / 100 * vh;
  var fx = bgFlipOf(bg, 'flipX') ? -1 : 1, fy = bgFlipOf(bg, 'flipY') ? -1 : 1;
  var sfx, sfy, dw, dh;
  if (fit === 'stretch') { sfx = vw / iw; sfy = vh / ih; dw = vw; dh = vh; }
  else {
    var s = fit === 'contain' ? Math.min(vw / iw, vh / ih) : Math.max(vw / iw, vh / ih);
    sfx = s; sfy = s; dw = iw * s; dh = ih * s;
  }
  /* 屏幕点 = 局部坐标 × zoom × 镜像 + 偏移；反解出可见的局部范围，再按显示比例映射回图像像素 */
  var denx = (zoom * fx) || 1e-6, deny = (zoom * fy) || 1e-6;
  var ax = (-vw / 2 - dx) / denx, bx = (vw / 2 - dx) / denx;
  var ay = (-vh / 2 - dy) / deny, by = (vh / 2 - dy) / deny;
  var ix0 = (Math.min(ax, bx) + dw / 2) / sfx, ix1 = (Math.max(ax, bx) + dw / 2) / sfx;
  var iy0 = (Math.min(ay, by) + dh / 2) / sfy, iy1 = (Math.max(ay, by) + dh / 2) / sfy;
  ix0 = Math.max(0, Math.min(iw, ix0)); ix1 = Math.max(0, Math.min(iw, ix1));
  iy0 = Math.max(0, Math.min(ih, iy0)); iy1 = Math.max(0, Math.min(ih, iy1));
  if (ix1 - ix0 < 1) { ix0 = 0; ix1 = iw; }
  if (iy1 - iy0 < 1) { iy0 = 0; iy1 = ih; }
  return { sx: ix0, sy: iy0, sw: ix1 - ix0, sh: iy1 - iy0 };
}
function sampleMedia(el){
  try {
    var r = sampleRegion(el);
    if (!r) return;
    if (!inkCanvas) inkCanvas = document.createElement('canvas');
    inkCanvas.width = 24; inkCanvas.height = 24;
    var ctx = inkCanvas.getContext('2d');
    if (!ctx) throw new Error('no-2d-context');
    ctx.drawImage(el, r.sx, r.sy, r.sw, r.sh, 0, 0, 24, 24);
    var d = ctx.getImageData(0, 0, 24, 24).data, sum = 0, cen = 0, cn = 0, rs = 0, gs = 0, bs = 0, n = 0;
    for (var i = 0; i < d.length; i += 4) {
      var px = (i / 4) % 24, py = Math.floor(i / 4 / 24);
      var L = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      sum += L; rs += d[i]; gs += d[i + 1]; bs += d[i + 2]; n++;
      if (px > 5 && px < 18 && py > 5 && py < 18) { cen += L; cn++; }
    }
    var allL = n ? sum / n : 0, centerL = cn ? cen / cn : allL;
    mediaLum = allL * 0.55 + centerL * 0.45;   /* 整体亮度为主、中心区域加权（取样区=变换后可见区） */
    /* 完整显示的留边底色取可见区平均色：整屏平均亮度与取样亮度一致，留边不影响反色判断 */
    if (n) document.documentElement.style.setProperty('--bg-pad', 'rgb(' + Math.round(rs / n) + ',' + Math.round(gs / n) + ',' + Math.round(bs / n) + ')');
  } catch (e) {
    mediaLum = null;   /* 采样失败回退主题默认配色 */
  }
  applyInk();
}
/* 偏移/缩放/镜像变化后重取样：60ms 合并，避免拖动滑块时反复重绘 canvas */
var viewSampleTimer = null;
function resampleInk(){
  var bg = state.bg || DEF.bg;
  if (bg.type === 'image') { var img = $('#bgImg'); if (img && img.naturalWidth) sampleMedia(img); }
  else if (bg.type === 'video') { var v = $('#bgVid'); if (v && v.videoWidth) sampleMedia(v); }
}
function requestResample(){
  if (viewSampleTimer) return;
  viewSampleTimer = setTimeout(function(){ viewSampleTimer = null; resampleInk(); }, 60);
}
/* 统一写入入口：fit / px / py / zoom / flipX / flipY（写入即持久化并实时生效） */
function setBgView(k, v){
  var bg = state.bg || DEF.bg;
  if (k === 'fit') bg.fit = bgFitOf({ type: bg.type, fit: v });
  else if (k === 'flipX' || k === 'flipY') bg[k] = !!v;
  else if (k === 'px' || k === 'py') bg[k] = Math.max(-50, Math.min(50, Math.round(bgNum(v, 0))));
  else if (k === 'zoom') { var z = bgNum(v, 100); if (z > 3) z = z / 100; bg[k] = Math.max(1, Math.min(3, z)); }
  else return null;
  save();
  applyBgView();
  requestResample();
  return bg;
}
function resetBgView(){
  var bg = state.bg || DEF.bg;
  bg.fit = 'cover'; bg.px = 0; bg.py = 0; bg.zoom = 1; bg.flipX = false; bg.flipY = false;
  save(); applyBgView(); resampleInk(); renderSettings();
  toast('已恢复默认显示：填满 · 无偏移 · 100% · 不镜像');
}
/* 窗口尺寸变化：百分比偏移与相对缩放需重算 */
var viewResizeTimer = null, viewRafId = 0;
window.addEventListener('resize', function(){
  /* 按帧合并：拖动窗口时 resize 事件可达每秒上百次，applyBgView 会重算图片/画布尺寸并写样式，
   * 旧实现每个事件都同步跑一遍。现在先按帧节流，尾部再用 150ms 定时器做一次终态校正。 */
  if (!viewRafId) {
    viewRafId = requestAnimationFrame(function(){ viewRafId = 0; try { applyBgView(); } catch (e) {} });
  }
  if (viewResizeTimer) clearTimeout(viewResizeTimer);
  viewResizeTimer = setTimeout(function(){ viewResizeTimer = null; try { applyBgView(); } catch (e) {} requestResample(); }, 150);
});
/* 纯色 / 渐变属于"完全可控的填充"：遮罩只取用户设定值（默认 30%），不再按亮度强行抬高。
 * 旧逻辑在浅色主题下把深色背景的遮罩钳到 55% 白纱，屏幕颜色被冲成中灰，
 * 用户会认为"点了深色色卡颜色没变"；抬高后的中灰还会让自动反色误判。 */
/* 纯色/渐变实际填充到屏幕上的亮度（深色主题下"未被显式选择"的接近纯白背景会被替换成 #0f0f12，需一并反映；
 *  用户显式选过的颜色照原样填充，因此按真实亮度返回） */
function fillLum(bg){
  bg = bg || DEF.bg;
  var L = bgLum(bg);
  if (L === null) return null;
  if (currentTheme() === 'dark' && bg.type === 'color' && L > 0.8 && !bg.picked) return 0.045;
  return L;
}
/* 纯色/渐变按实际填充明暗选择遮罩色：亮底用白纱、暗底用黑纱，颜色因此不被冲淡 */
function flatScrimColor(bg){
  var L = fillLum(bg);
  if (L === null) return null;
  return L >= 0.5 ? '255,255,255' : '0,0,0';
}
/* 遮罩强度 = 用户设定值，钳制在 0~0.7；纯色/渐变/图片/视频一视同仁（V1.3.4 修正）。
 * 旧版对图片/视频背景强制保底 24%（浅色）/ 34%（深色），并对中灰地带自动抬到最多 88%，
 * 用户把遮罩拖到 0 后仍会看到一层纱。现在渲染只取用户值：0 就是 0，不做任何自动抬升；
 * 对比度不足改由 scrimAdvice() 给出"只读建议文案"，绝不回写用户数值。
 * theme 形参仅为兼容既有调用点保留，不参与计算。 */
function scrimFor(bg, theme){
  bg = bg || DEF.bg;
  return Math.max(0, Math.min(0.7, bg.scrim == null ? 0.3 : bg.scrim));
}
/* 遮罩建议（只读，V1.3.4 新增）：替代旧版 scrimFor 里"自动抬遮罩"的对比度兜底能力。
 * 旧版把中灰地带（effective 亮度 0.13~0.42）自动抬到最多 88%，会静默覆盖用户设定值，
 * 表现为"遮罩拖到 0 仍有一层"。现在渲染只认用户值，对比度不足时由本函数给出「建议百分比」，
 * 仅用于设置面板的一行文字提示：不改用户数值、不写 state、不参与 CSS 计算。
 * 返回建议百分比整数（取整向上），无需建议时返回 null。 */
function scrimAdvice(bg){
  bg = bg || DEF.bg;
  var theme = currentTheme();
  var L0 = bgLum(bg);
  if (L0 === null) return null;
  var a = scrimFor(bg);
  /* 遮罩色口径与 effLum 一致：纯色/渐变亮底白纱、暗底黑纱；媒体沿用主题遮罩色 */
  var sc;
  if (bg.type === 'color' || bg.type === 'gradient') sc = L0 >= 0.5 ? 1 : 0;
  else sc = theme === 'dark' ? 0 : 1;
  var eff = L0 * (1 - a) + sc * a;
  if (!(eff > 0.13 && eff < 0.42)) return null;
  var target = theme === 'dark' ? 0.09 : 0.32;
  var need = (target - L0) / ((sc - L0) || 1e-6);
  if (!isFinite(need)) return null;
  need = Math.max(0, Math.min(0.7, need));
  var pct = Math.ceil(need * 100 - 1e-6);
  return pct > Math.round(a * 100) ? pct : null;
}
function applyBg(){
  var bg = state.bg || DEF.bg;
  var fill = $('#bgFill'), img = $('#bgImg'), vid = $('#bgVid');
  stopInkTimer();
  var lum = bg.type === 'color' ? lumOf(bgColorOf(bg)) : null;
  var themeNow = currentTheme();
  var flat = bg.type === 'color' || bg.type === 'gradient' || !bg.value;
  document.documentElement.style.setProperty('--scrim', String(scrimFor(bg, themeNow)));
  /* 遮罩颜色：纯色/渐变按填充明暗选白纱或黑纱（保住色相），媒体沿用主题遮罩色 */
  var scrimColorNow = flat ? flatScrimColor(bg) : null;
  if (scrimColorNow) document.documentElement.style.setProperty('--scrim-color', scrimColorNow);
  else document.documentElement.style.removeProperty('--scrim-color');
  if (bg.type === 'color' || bg.type === 'gradient' || !bg.value) {
    revokeMedia();
    img.hidden = true; img.removeAttribute('src');
    vid.hidden = true; vid.pause(); vid.removeAttribute('src');
    /* 纯色取记忆值，渐变由 grad 配置实时生成 css（角度/色标改动即刻反映到 computed background） */
    var v = bg.type === 'color' ? bgColorOf(bg)
      : (bg.type === 'gradient' ? gradCssOf(gradOf(bg)) : (bg.value || '#ffffff'));
    if (themeNow === 'dark' && lum !== null && lum > 0.8 && !bg.picked) {
      /* 仅"默认背景"在深色主题下压暗；用户显式选过的亮色按所选颜色上屏 */
      fill.style.background = '#0f0f12';
      document.documentElement.style.setProperty('--page-bg', '#0b0b0d');
    } else {
      fill.style.background = v;
      document.documentElement.style.setProperty('--page-bg', bg.type === 'color' ? v : '#ececf0');
    }
    mediaLum = null;
    mediaUrlShown = '';
    applyBgView();
    applyInk();
    return;
  }
  fill.style.background = '#0b0b0d';
  document.documentElement.style.setProperty('--page-bg', '#0b0b0d');
  var p;
  if (String(bg.value).indexOf('data:') === 0) {
    p = Promise.resolve(bg.value);
  } else {
    p = IDB.get(String(bg.value).replace(/^media:/, '')).then(function(blob){
      if (!blob) throw new Error('missing');
      revokeMedia();
      mediaUrl = URL.createObjectURL(blob);
      return mediaUrl;
    });
  }
  return p.then(function(url){
    mediaUrlShown = url;
    if (bg.type === 'image') {
      vid.hidden = true; vid.pause(); vid.removeAttribute('src');
      mediaLum = null;
      img.onload = function(){ applyBgView(); sampleMedia(img); };
      img.hidden = false; img.src = url;
      applyBgView();
      if (img.complete) sampleMedia(img);
    } else {
      img.hidden = true; img.removeAttribute('src');
      mediaLum = null;
      vid.onloadeddata = function(){ applyBgView(); sampleMedia(vid); };
      vid.hidden = false; vid.src = url; vid.muted = true; vid.loop = true;
      applyBgView();
      var play = vid.play();
      if (play && play.catch) play.catch(function(){});
      stopInkTimer();
      inkTimer = setInterval(function(){
        if (!vid.hidden && !vid.paused) sampleMedia(vid);
      }, 2000);
    }
  }).catch(function(){
    fill.style.background = '#ffffff';
    document.documentElement.style.setProperty('--page-bg', '#ffffff');
    mediaLum = null;
    mediaUrlShown = '';
    applyBgView();
    applyInk();
    toast('背景素材不可用，已恢复默认背景');
  });
}
function setBg(type, value){
  bgTab = type;
  state.bg.type = type;
  state.bg.value = value;
  state.bg.picked = true;   /* 显式选择：深色主题下不再把亮色压暗成 #0f0f12 */
  /* 切换类型时同步各自的记忆字段：纯色记 color，渐变记 grad，切回来不丢配置 */
  if (type === 'color') { var cS = hexNorm(value); if (cS) state.bg.color = cS; }
  if (type === 'gradient') { var gS = parseGradCss(value); if (gS) state.bg.grad = gS; }
  /* 不再按颜色亮度强制抬高遮罩：遮罩只由用户设置决定（默认 30%），
   * 否则每点一次深色就偷偷把遮罩写死到 42%/45%，颜色被永久冲淡且滑杆值与实际不符 */
  save(); applyBg(); renderSettings();
}
/* 纯色：取色器 / 十六进制输入 / 预设色卡 统一入口。opt.silent=true 时不重渲染设置面板
   （拖动取色器时会连续触发，重渲染会把取色器元素重建、弹层被关掉） */
function setBgColor(hex, opt){
  var c = hexNorm(hex);
  if (!c) return false;
  var dark = currentTheme() === 'dark';
  state.bg.type = 'color';
  state.bg.value = c;
  state.bg.color = c;
  state.bg.picked = true;   /* 显式选择：深色主题下浅色也要原样生效 */
  bgTab = 'color';
  /* 同上：色卡/取色器只改颜色，不改用户设定的遮罩强度 */
  save(); applyBg();
  if (!(opt && opt.silent)) renderSettings();
  return true;
}
/* 渐变：patch 可含 angle / stops；写入后立即由 gradCssOf 生成 value 并上屏 */
function setBgGrad(patch, opt){
  var g = gradOf(state.bg);
  if (patch && typeof patch === 'object') {
    if (patch.angle !== undefined) g.angle = patch.angle;
    if (Array.isArray(patch.stops)) g.stops = patch.stops;
  }
  g = gradNorm(g);
  bgTab = 'gradient';
  state.bg.type = 'gradient';
  state.bg.grad = g;
  state.bg.value = gradCssOf(g);
  state.bg.picked = true;   /* 显式选择：与纯色一致，不再压暗 */
  save(); applyBg();
  if (!(opt && opt.silent)) renderSettings();
  return g;
}
/* 单个色标改颜色或位置（位置变化后按 p 重新排序生效） */
function setGradStop(i, patch, opt){
  var g = gradOf(state.bg);
  var s = g.stops[i];
  if (!s) return g;
  if (patch && patch.c !== undefined) { var c = hexNorm(patch.c); if (c) s.c = c; }
  if (patch && patch.p !== undefined) {
    var p = parseFloat(patch.p);
    if (isFinite(p)) s.p = Math.max(0, Math.min(100, p));
  }
  return setBgGrad({ stops: g.stops }, opt);
}
/* 增色标：插到当前最宽间隔的中点，颜色取两端混色，新增后整体观感不突变 */
function addGradStop(){
  var g = gradOf(state.bg);
  if (g.stops.length >= GRAD_MAX_STOPS) { toast('最多 6 个色标'); return g; }
  var bestI = 0, bestW = -1;
  for (var i = 0; i < g.stops.length - 1; i++) {
    var w = g.stops[i + 1].p - g.stops[i].p;
    if (w > bestW) { bestW = w; bestI = i; }
  }
  var a = g.stops[bestI], b = g.stops[bestI + 1];
  g.stops.push({ c: mixHex(a.c, b.c), p: Math.round((a.p + b.p) / 2) });
  return setBgGrad({ stops: g.stops });
}
/* 删色标：少于 2 个拒绝删除 */
function delGradStop(i){
  var g = gradOf(state.bg);
  if (g.stops.length <= GRAD_MIN_STOPS) { toast('至少保留 2 个色标'); return g; }
  g.stops.splice(i, 1);
  return setBgGrad({ stops: g.stops });
}
/* 一键反向：色标顺序与位置同时镜像（p → 100-p），视觉上整条渐变换向 */
function reverseGrad(){
  var g = gradOf(state.bg);
  g.stops = g.stops.slice().reverse().map(function(s){ return { c: s.c, p: Math.round((100 - s.p) * 10) / 10 }; });
  toast('渐变已反向');
  return setBgGrad({ stops: g.stops });
}
/* 自定义色卡：把当前纯色收进 memory 列表（最多 8 个，最新的在最前） */
function saveCustomColor(hex){
  var c = hexNorm(hex) || bgColorOf(state.bg);
  var arr = Array.isArray(state.bg.customColors) ? state.bg.customColors.slice() : [];
  var idx = arr.indexOf(c);
  if (idx >= 0) { arr.splice(idx, 1); arr.unshift(c); }
  else { arr.unshift(c); }
  state.bg.customColors = arr.slice(0, 8);
  save(); renderSettings();
  return c;
}
function delCustomColor(i){
  var arr = Array.isArray(state.bg.customColors) ? state.bg.customColors.slice() : [];
  if (i < 0 || i >= arr.length) return;
  arr.splice(i, 1);
  state.bg.customColors = arr;
  save(); renderSettings();
}
function resetBg(){
  revokeMedia();
  if (String(state.bg.value || '').indexOf('media:') === 0) {
    IDB.del(String(state.bg.value).replace(/^media:/, '')).catch(function(){});
  }
  state.bg = clone(DEF.bg);
  bgTab = 'color';
  save(); applyBg(); renderSettings();
  toast('已恢复默认白色背景');
}
function useMediaFile(file, kind){
  if (!file) return;
  if (file.size > 60 * 1024 * 1024) { toast('文件超过 60MB，请压缩后再试'); return; }
  var old = String(state.bg.value || '');
  storeMedia(file, kind).then(function(val){
    if (old.indexOf('media:') === 0) IDB.del(old.replace(/^media:/, '')).catch(function(){});
    bgTab = kind;
    state.bg.type = kind;
    state.bg.value = val;
    /* 仅在"从未设置过遮罩"时补默认 30%；用户显式设过 0 必须原样保留（V1.3.4 修正 !scrim 把 0 当未设置的问题） */
    if (state.bg.scrim == null) state.bg.scrim = 0.3;
    save();
    return applyBg();
  }).then(function(){
    renderSettings();
    toast(kind === 'image' ? '背景图片已更新' : '背景视频已就绪，静音循环播放');
  }).catch(function(){
    toast(kind === 'video' ? '视频过大且本机存储受限，请换更短的视频或改用图片背景' : '本地图片存储失败，请换一张更小的图片');
  });
}

/* ---- 命名空间登记（便于调试与外部扩展） ---- */
window.Binix = window.Binix || {};
window.Binix.background = { applyBg: applyBg, setBg: setBg, resetBg: resetBg, useMediaFile: useMediaFile, applyInk: applyInk, sampleMedia: sampleMedia, scrimFor: scrimFor, scrimAdvice: scrimAdvice, storeMedia: storeMedia, blobToDataURL: blobToDataURL, revokeMedia: revokeMedia,
  /* 显示方式与自由变换 */
  applyBgView: applyBgView, setBgView: setBgView, resetBgView: resetBgView, bgFitOf: bgFitOf, sampleRegion: sampleRegion, resampleInk: resampleInk,
  /* 纯色与渐变自由定制 */
  setBgColor: setBgColor, setBgGrad: setBgGrad, setGradStop: setGradStop, addGradStop: addGradStop, delGradStop: delGradStop,
  reverseGrad: reverseGrad, saveCustomColor: saveCustomColor, delCustomColor: delCustomColor,
  gradOf: gradOf, gradNorm: gradNorm, gradCssOf: gradCssOf, gradLumOf: gradLumOf, parseGradCss: parseGradCss,
  bgColorOf: bgColorOf, hexNorm: hexNorm, colorOk: colorOk, mixHex: mixHex, GRAD_MAX_STOPS: GRAD_MAX_STOPS, GRAD_MIN_STOPS: GRAD_MIN_STOPS,
  /* 亮度与反色判定（供调试与自动化验证） */
  bgLum: bgLum, effLum: effLum, inkOf: inkOf, lumOf: lumOf };

