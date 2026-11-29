/* BinixOvO Tab · js/app.js —— 职责：事件绑定（事件委托集中处理）与启动入口 init / 自动初始化
 * 依赖：全部模块 ｜ 暴露：window.Binix.app */

/* ================= 新窗口打开（V1.1.0：Ctrl / Command + 单击磁贴） =================
 * 只做「一次点击 → 一次 chrome.windows.create」，不监听鼠标移动、不逐帧渲染。
 * 尺寸策略：优先用用户上次手动调整过的新窗口尺寸（记在 localStorage），
 *          否则按当前窗口可用尺寸收一点，取不到时回落 1200×800。 */
var NEWWIN_KEY = 'binixovo.tab.newwin.v1';   /* 用户调整过的新窗口尺寸（w/h），独立前缀不与扩展状态键冲突 */
var newWinId = 0;                            /* 本功能创建的窗口 id，用于跟踪用户调整后的尺寸 */
var newWinBound = false;                      /* onBoundsChanged 只注册一次 */

function newWinHasApi(){
  return (typeof chrome !== 'undefined') && !!chrome.windows && typeof chrome.windows.create === 'function';
}
function newWinSavedSize(){
  try {
    var s = JSON.parse(localStorage.getItem(NEWWIN_KEY) || 'null');
    if (s && s.w >= 480 && s.h >= 400) return { w: s.w, h: s.h };
  } catch (e) {}
  return null;
}
/* 用户拖拽调整新窗口大小后记住，下次仍用这个尺寸（等价于「允许浏览器记忆尺寸」） */
function newWinTrack(id){
  if (!id) return;
  newWinId = id;
  if (newWinBound) return;
  try {
    chrome.windows.onBoundsChanged.addListener(function(w){
      if (!w || w.id !== newWinId) return;
      try { localStorage.setItem(NEWWIN_KEY, JSON.stringify({ w: w.width, h: w.height })); } catch (e) {}
    });
    newWinBound = true;
  } catch (e) {}
}
/* 兜底：新窗口不可用 / 创建失败时改用新标签页，仍失败则给出可读提示，绝不静默无反应 */
function newWinFallback(url, note){
  var w = null;
  try { w = window.open(url, '_blank'); } catch (e) { w = null; }
  if (w) { toast(note); return true; }
  toast('未能在新窗口打开该链接，请允许本站弹出窗口后重试');
  return false;
}
function openLinkInNewWindow(url){
  if (!url) return false;
  if (!newWinHasApi()) return newWinFallback(url, '当前环境不支持新窗口，已改为新标签页打开');
  var size = newWinSavedSize();
  function create(w, h){
    try {
      chrome.windows.create({ url: url, type: 'normal', focused: true, width: w, height: h }, function(win){
        if (chrome.runtime && chrome.runtime.lastError) { newWinFallback(url, '新窗口创建失败，已改为新标签页打开'); return; }
        if (win && win.id) newWinTrack(win.id);
      });
    } catch (e) { newWinFallback(url, '新窗口创建失败，已改为新标签页打开'); }
  }
  if (size) { create(size.w, size.h); return true; }
  try {
    chrome.windows.getCurrent(function(cur){
      var w = (cur && cur.width) ? Math.max(900, Math.min(1680, cur.width - 80)) : 1200;
      var h = (cur && cur.height) ? Math.max(640, Math.min(1040, cur.height - 80)) : 800;
      create(w, h);
    });
  } catch (e) { create(1200, 800); }
  return true;
}
/* 仅「纯 Ctrl / ⌘」触发：Ctrl+Shift、Ctrl+Alt 等组合保持浏览器原生行为，避免重复打开 */
function isNewWindowClick(e){
  return !!(e && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.button === 0);
}

/* ================= binder ================= */
var ctxHandler = null;
var lastDragEnd = 0;   /* 拖拽结束时刻：屏蔽拖拽尾随触发的那一次 click，避免排序后误开新窗口 */
function openDrawer(){
  bgTab = (state.bg && state.bg.type) || 'color';
  /* 打开设置前显式收口搜索栏的两个弹出面板：外部点击本来已能关掉，这里再显式保证一次，
     避免以后改绑定方式 / 换成程序化触发时漏关，导致栏体停在拼合态（v1.0.2） */
  if (typeof closeEngineMenu === 'function') closeEngineMenu(false);
  if (typeof closeSuggestions === 'function') closeSuggestions(false);
  renderSettings();
  $('#drawerOverlay').classList.add('show');
}
function closeDrawer(){ $('#drawerOverlay').classList.remove('show'); }
function switchBgTab(t){
  bgTab = t;
  var bg = state.bg;
  /* 纯色/渐变各自有独立记忆：切到某类时若当前不是该类，就用该类记住的配置恢复（不再被另一类的 value 顶掉） */
  if (t === 'color') {
    if (bg.type !== 'color') setBgColor(bgColorOf(bg));
    else renderSettings();
    return;
  }
  if (t === 'gradient') {
    if (bg.type !== 'gradient') setBgGrad({});
    else renderSettings();
    return;
  }
  renderSettings();
}
function resetAll(){
  confirmBox('清空全部数据', '将删除所有分类、磁贴与背景设置，并恢复为初始状态。此操作不可撤销。', function(){
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    /* 连同设置面板折叠状态一起恢复默认（否则清空后仍沿用上次的展开组合） */
    try { localStorage.removeItem('binixovo.tab.sec.v1'); } catch (e) {}
    if (window.Binix && Binix.ui && Binix.ui.secReset) Binix.ui.secReset();
    icoClearAll();
    IDB.keys().then(function(keys){
      (keys || []).forEach(function(k){ IDB.del(k).catch(function(){}); });
    }).catch(function(){});
    revokeMedia();
    location.reload();
  }, '清空');
}
function bind(){
  $('#sideSettings').addEventListener('click', openDrawer);
  /* 「导入书签」已从内容条迁移到设置面板「数据」分区（data-act='import-bookmark'），此处只保留空状态入口
   * 空状态入口同样走统一导入编排：扩展环境直读书签树，非扩展环境（file:// 双击）弹文件选择 */
  $('#emptyImport').addEventListener('click', function(){ window.Binix.bookmarks.startImport(); });
  $('#addTileBtn').addEventListener('click', function(){ openLinkForm(); });
  $('#emptyAdd').addEventListener('click', function(){ openLinkForm(); });
  $('#catAdd').addEventListener('click', function(){ addCatForm(); });
  /* 搜索栏：左侧引擎按钮（点击开合下拉 + 键盘可操作）、右侧放大镜（点击搜索，与回车同一条 doSearch） */
  try { bindEngineUI(); } catch (err) {}
  $('#modalCancel').addEventListener('click', closeModal);
  $('#modalOk').addEventListener('click', function(){
    if (!modalSubmit) { closeModal(); return; }
    var r = modalSubmit();
    if (r === false) return;
    closeModal();
  });
  $('#modal').addEventListener('click', function(e){ if (e.target.id === 'modal') closeModal(); });
  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#drawerOverlay').addEventListener('click', function(e){ if (e.target.id === 'drawerOverlay') closeDrawer(); });

  $('#q').addEventListener('keydown', function(e){ if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });

  $('#cats').addEventListener('click', function(e){
    /* V1.2.0：分类「更多」按钮 → collect 完整上下文菜单（V1.2.1 起移除 5 个建文件夹/分组入口；还原/共享/重命名/锁定/星标/归档/置顶/导入/排序/去重/移动/回收站/分组打开）；
       collect 未就绪时回落到 tiles.js 原分类菜单，保证功能不丢 */
    var more = e.target.closest ? e.target.closest('[data-catmenu]') : null;
    if (more) {
      e.stopPropagation();
      var mid = more.getAttribute('data-catmenu');
      var C = (window.Binix && window.Binix.collect) || null;
      if (C) C.catMenu(mid, { el: more });
      else openCatMenu(mid, { el: more });
      return;
    }
    /* 批次子项的「更多」按钮 → 批次上下文菜单 */
    var bmore = e.target.closest ? e.target.closest('[data-batchmenu]') : null;
    if (bmore) {
      e.stopPropagation();
      var BC = (window.Binix && window.Binix.collect) || null;
      if (BC) BC.batchMenu(bmore.getAttribute('data-batchmenu'), bmore.getAttribute('data-batchkey'), { el: bmore });
      return;
    }
    /* 批次子项（仅「临时收纳」分类下存在）：只切换批次过滤，父项保持选中态；
       子项与分类行是兄弟节点，这里先于 .cat 判定，避免冒泡到父项触发收起 */
    var sub = e.target.closest ? e.target.closest('.cat-batch') : null;
    if (sub) {
      var subCat = sub.getAttribute('data-batchcat');
      var subBatch = sub.getAttribute('data-batch');
      var prevBatch = (window.Binix.tiles && window.Binix.tiles.activeBatchKey) ? window.Binix.tiles.activeBatchKey() : null;
      var subChanged = subCat !== activeCat || subBatch !== prevBatch;
      activeCat = subCat;
      if (window.Binix.tiles && window.Binix.tiles.setActiveBatch) window.Binix.tiles.setActiveBatch(subBatch);
      if (window.Binix.batch && window.Binix.batch.isActive()) window.Binix.batch.clear();
      renderCats();
      if (subChanged && window.Binix.tiles && window.Binix.tiles.renderGridSwap) window.Binix.tiles.renderGridSwap();
      else renderGrid();
      return;
    }
    var el = e.target.closest ? e.target.closest('.cat') : null;
    if (!el) return;
    var nextCat = el.getAttribute('data-cat');
    /* 「临时收纳」父项（带批次子项）：一次点击同时完成「选中该分类（展示全部收纳磁贴）」+「展开/收起批次列表」，
       避免出现「先展开、再点一次才能看到磁贴」的两步操作；已在该分类时再点即为收起 */
    if (el.getAttribute('data-catsubs') === '1' && window.Binix.tiles && window.Binix.tiles.toggleCatSubs) {
      var prevKey = (window.Binix.tiles.activeBatchKey) ? window.Binix.tiles.activeBatchKey() : null;
      var pChanged = nextCat !== activeCat || prevKey !== null;
      activeCat = nextCat;
      if (window.Binix.tiles.setActiveBatch) window.Binix.tiles.setActiveBatch(null);
      if (window.Binix.batch && window.Binix.batch.isActive()) window.Binix.batch.clear();
      window.Binix.tiles.toggleCatSubs(nextCat);   /* 内部会重绘侧栏 */
      if (pChanged && window.Binix.tiles.renderGridSwap) window.Binix.tiles.renderGridSwap();
      else renderGrid();
      return;
    }
    var changed = nextCat !== activeCat;
    activeCat = nextCat;
    /* 离开批次视图（切到普通分类 / 全部）时清掉批次过滤，回到该分类的完整磁贴 */
    if (window.Binix.tiles && window.Binix.tiles.setActiveBatch) window.Binix.tiles.setActiveBatch(null);
    /* 切换分类 / 视图时清空已选（多选模式保留，选中范围始终限定在当前视图可见的磁贴） */
    if (window.Binix.batch && window.Binix.batch.isActive()) window.Binix.batch.clear();
    renderCats();
    /* 真正切换分类才走转场（淡出 + 错峰淡入）；重复点击当前分类只做静默刷新 */
    if (changed && window.Binix.tiles && window.Binix.tiles.renderGridSwap) window.Binix.tiles.renderGridSwap();
    else renderGrid();
  });
  $('#cats').addEventListener('contextmenu', function(e){
    /* V1.2.0：批次子项右键 → 批次菜单；分类右键 → 分类菜单（均走 collect 完整菜单） */
    var C = (window.Binix && window.Binix.collect) || null;
    var bEl = e.target.closest ? e.target.closest('.cat-batch') : null;
    if (bEl) {
      e.preventDefault();
      if (C) C.batchMenu(bEl.getAttribute('data-batchcat'), bEl.getAttribute('data-batch'), { x: e.clientX, y: e.clientY });
      return;
    }
    var el = e.target.closest ? e.target.closest('.cat') : null;
    if (!el) return;
    var id = el.getAttribute('data-cat');
    if (id === 'all') return;
    e.preventDefault();
    if (C) C.catMenu(id, { x: e.clientX, y: e.clientY });
    else openCatMenu(id, { x: e.clientX, y: e.clientY });
  });

  var grid = $('#grid');
  grid.addEventListener('click', function(e){
    /* 多选模式：点击整块磁贴即勾选 / 取消，屏蔽「更多」菜单、文件夹展开与链接跳转 */
    if (window.Binix.batch && window.Binix.batch.isActive()) {
      var bt = e.target.closest ? e.target.closest('.tile') : null;
      if (!bt) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      window.Binix.batch.toggleId(bt.getAttribute('data-id'));
      return;
    }
    /* Ctrl / Command + 单击磁贴 → 新窗口打开（V1.1.0）。
       批量选择模式已在上方 return，点击仍只做选中；文件夹磁贴无 href，交给下方文件夹逻辑；
       「更多」按钮不参与；刚结束拖拽的那一次 click 不算点击。 */
    if (isNewWindowClick(e)) {
      var lt = (!e.target.closest || e.target.closest('.tile-more')) ? null : e.target.closest('.tile');
      if (lt && lt.tagName === 'A' && lt.getAttribute('href') && (Date.now() - lastDragEnd > 300)) {
        e.preventDefault();
        e.stopPropagation();
        openLinkInNewWindow(lt.getAttribute('href'));
        return;
      }
    }
    var more = e.target.closest ? e.target.closest('.tile-more') : null;
    if (!more) return;
    e.preventDefault(); e.stopPropagation();
    var tile = more.closest('.tile');
    openTileMenu(tile.getAttribute('data-id'), { el: more });
  });
  grid.addEventListener('contextmenu', function(e){
    /* 多选模式屏蔽右键菜单（避免与勾选操作互相干扰） */
    if (window.Binix.batch && window.Binix.batch.isActive()) { e.preventDefault(); return; }
    var tile = e.target.closest ? e.target.closest('.tile') : null;
    if (!tile) return;
    e.preventDefault();
    openTileMenu(tile.getAttribute('data-id'), { x: e.clientX, y: e.clientY });
  });
  grid.addEventListener('dragstart', onDragStart);
  grid.addEventListener('dragover', onDragOver);
  grid.addEventListener('dragend', function(e){ lastDragEnd = Date.now(); onDragEnd(e); });
  grid.addEventListener('drop', function(e){ e.preventDefault(); if (dragId) onDragEnd(e); });

  $('#ctx').addEventListener('click', function(e){
    var btn = e.target.closest ? e.target.closest('.ctx-item') : null;
    if (!btn) return;
    var it = ctxItems[parseInt(btn.getAttribute('data-i'), 10)];
    var fn = ctxHandler;
    closeMenu();
    if (it && fn) fn(it.key);
  });

  $('#drawerBody').addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-act],[data-theme-val],[data-tile-size],[data-bgtab],[data-bgtype],[data-bgfit],[data-bgviewk],[data-bgcolorcustom],[data-delcolorcustom],[data-gradtpl],[data-gradquick],[data-delstop],#faviconSw,#freeSw,#inkSw,#bgFlipX,#bgFlipY') : null;
    if (!t) return;
    if (t.hasAttribute('data-theme-val')) { state.theme = t.getAttribute('data-theme-val'); save(); applyTheme(); renderSettings(); return; }
    if (t.hasAttribute('data-tile-size')) {
      state.tile = parseInt(t.getAttribute('data-tile-size'), 10);
      save(); applyTileSize();
      if (state.freeLayout) renderGridQuiet();   /* 自由排版下网格步长随磁贴尺寸变化，需重排（属设置调整，不重播入场动画） */
      renderSettings();
      return;
    }
    if (t.hasAttribute('data-bgtab')) { switchBgTab(t.getAttribute('data-bgtab')); return; }
    if (t.hasAttribute('data-bgtype')) {
      /* 预设色卡统一走 setBgColor：同步色卡高亮、自定义输入框与记忆字段 */
      var bt = t.getAttribute('data-bgtype'), bv = t.getAttribute('data-val');
      if (bt === 'color') setBgColor(bv); else setBg(bt, bv);
      return;
    }
    if (t.hasAttribute('data-bgcolorcustom')) {
      var ci = parseInt(t.getAttribute('data-bgcolorcustom'), 10);
      var cl = (state.bg.customColors || [])[ci];
      if (cl) setBgColor(cl);
      return;
    }
    if (t.hasAttribute('data-delcolorcustom')) { delCustomColor(parseInt(t.getAttribute('data-delcolorcustom'), 10)); return; }
    if (t.hasAttribute('data-gradtpl')) {
      var tp = GRAD_TEMPLATES[parseInt(t.getAttribute('data-gradtpl'), 10)];
      if (tp) setBgGrad({ angle: tp.angle, stops: tp.stops.map(function(s){ return { c: s.c, p: s.p }; }) });
      return;
    }
    if (t.hasAttribute('data-gradquick')) { setBgGrad({ angle: parseInt(t.getAttribute('data-gradquick'), 10) }); return; }
    if (t.hasAttribute('data-delstop')) { delGradStop(parseInt(t.getAttribute('data-delstop'), 10)); return; }
    if (t.hasAttribute('data-bgfit')) { setBgView('fit', t.getAttribute('data-bgfit')); renderSettings(); return; }
    if (t.hasAttribute('data-bgviewk')) {
      /* 单项重置：偏移归零、缩放归 100% */
      var rk = t.getAttribute('data-bgviewk');
      setBgView(rk, rk === 'zoom' ? 1 : 0);
      renderSettings();
      return;
    }
    if (t.id === 'bgFlipX' || t.id === 'bgFlipY') {
      var fk = t.id === 'bgFlipX' ? 'flipX' : 'flipY';
      setBgView(fk, !(state.bg && state.bg[fk] === true));
      var onNow = !!(state.bg && state.bg[fk] === true);
      t.classList.toggle('on', onNow);
      t.setAttribute('aria-checked', String(onNow));
      return;
    }
    if (t.id === 'inkSw') {
      state.autoInk = !state.autoInk;
      save();
      t.classList.toggle('on', state.autoInk);
      t.setAttribute('aria-checked', String(state.autoInk));
      applyInk();
      secRefresh();
      return;
    }
    if (t.id === 'freeSw') {
      window.Binix.freelayout.toggleFreeLayout(!state.freeLayout);
      secRefresh();
      return;
    }
    if (t.id === 'faviconSw') {
      state.favicon = !state.favicon;
      save(); t.classList.toggle('on', state.favicon);
      t.setAttribute('aria-checked', String(state.favicon));
      if (state.favicon) icoResume(); else icoAbortAll();
      renderGrid();
      secRefresh();
      return;
    }
    var act = t.getAttribute('data-act');
    if (act === 'pick-image') $('#fileImage').click();
    else if (act === 'pick-video') $('#fileVideo').click();
    else if (act === 'reset-bg') resetBg();
    else if (act === 'reset-bg-view') resetBgView();
    else if (act === 'save-color') { var sc = saveCustomColor(); toast('已存入我的色卡：' + String(sc).toUpperCase()); }
    else if (act === 'add-stop') addGradStop();
    else if (act === 'reverse-grad') reverseGrad();
    else if (act === 'import-bookmark') window.Binix.bookmarks.startImport();
    else if (act === 'export') exportData();
    else if (act === 'import-json') $('#fileJson').click();
    else if (act === 'import-preset') importPreset();
    else if (act === 'clear-ico') {
      clearIconCache();
      /* 引擎图标（胶囊 / 下拉 / 设置面板）同样走本地缓存，一并清掉并就地重绘，
         否则「清空图标缓存」只对磁贴生效、引擎图标永远命中旧缓存 */
      try {
        window.Binix.ui.clearEngIconCache();
        window.Binix.ui.syncEngineBtn();
        window.Binix.ui.renderSettings();
      } catch (err) {}
    }
    else if (act === 'pack-layout') window.Binix.freelayout.packCategory();
    else if (act === 'reset-all') resetAll();
  });
  $('#drawerBody').addEventListener('change', function(e){
    var ct = e.target;
    /* 引擎切换已统一走 setEngine（设置面板卡片 + 搜索栏下拉），原 select#engineSel 已由卡片墙取代 */
    /* 十六进制输入失焦/回车时规范化（输入过程中的非法值已被 input 层忽略） */
    if (ct.id === 'bgColorHex') { setBgColor(ct.value); return; }
    /* 色标位置：数字框失焦/回车兜底再提交一次（防浏览器未派发 input 时被重渲染回滚），
       range 拖动时行序可能变化，松手后重渲染一次让行按位置重新排序展示 */
    if (ct.classList && (ct.classList.contains('stop-p') || ct.classList.contains('stop-num'))) {
      if (ct.classList.contains('stop-num')) {
        var sIdx = parseInt(ct.getAttribute('data-stopi'), 10);
        var sPct = parseInt(ct.value, 10);
        if (isFinite(sIdx) && isFinite(sPct)) setGradStop(sIdx, { p: Math.max(0, Math.min(100, sPct)) }, { silent: true });
      }
      syncGradLive(); renderSettings(); return;
    }
  });
  /* 实时预览调度（性能优化点）：取色器与滑块的 input 事件在拖动时每秒可达几十次，
   * 每次都会整轮重算背景 / 渐变并写大量 CSS 变量（applyBg、syncGradLive 内部都是样式写入，
   * 会触发重排重绘）。这里把「绘制」按帧合并：同一类绘制每帧最多执行一次，
   * 且始终使用最新一次事件的数据；状态写入仍然即时完成，松手后最后一帧必定执行，
   * 因此最终视觉结果与逐次执行完全一致，只是省掉了拖动过程中的中间帧绘制。 */
  var liveJobs = Object.create(null), liveRaf = 0;
  function livePaint(key, fn){
    liveJobs[key] = fn;
    if (liveRaf) return;
    liveRaf = requestAnimationFrame(function(){
      liveRaf = 0;
      var jobs = liveJobs;
      liveJobs = Object.create(null);
      for (var k in jobs) { try { jobs[k](); } catch (e) {} }
    });
  }
  $('#drawerBody').addEventListener('input', function(e){
    var t = e.target;
    /* 纯色自定义：取色器与十六进制输入双向实时生效（silent 避免重渲染把取色器弹层关掉） */
    if (t.id === 'bgColorPick' || t.id === 'bgColorHex') {
      if (setBgColor(t.value, { silent: true })) {
        var cv = t.value;
        livePaint('color', function(){ syncColorLive(cv); });
      }
      return;
    }
    /* 渐变角度：滑块 0~360，实时改 computed background */
    if (t.id === 'gradAngle') {
      setBgGrad({ angle: parseInt(t.value, 10) }, { silent: true });
      livePaint('grad', syncGradLive);
      return;
    }
    /* 单个色标改颜色 / 改位置 */
    if (t.classList && t.classList.contains('stop-c')) {
      setGradStop(parseInt(t.getAttribute('data-stopi'), 10), { c: t.value }, { silent: true });
      livePaint('grad', syncGradLive);
      return;
    }
    if (t.classList && (t.classList.contains('stop-p') || t.classList.contains('stop-num'))) {
      setGradStop(parseInt(t.getAttribute('data-stopi'), 10), { p: t.value }, { silent: true });
      livePaint('grad', syncGradLive);
      return;
    }
    if (t.id === 'scrimRange') {
      state.bg.scrim = parseInt(t.value, 10) / 100;
      save();
      livePaint('bg', applyBg);
      var v = $('#scrimVal');
      if (v) v.textContent = t.value + '%';
      secRefresh();
      /* 遮罩建议只读：随拖动同步提示行，不写回数值、不打断拖动（V1.3.4） */
      syncScrimAdvice();
    }
    if (t.id === 'bgPx' || t.id === 'bgPy' || t.id === 'bgZoom') {
      var vk = t.id === 'bgPx' ? 'px' : (t.id === 'bgPy' ? 'py' : 'zoom');
      setBgView(vk, t.id === 'bgZoom' ? parseInt(t.value, 10) / 100 : parseInt(t.value, 10));
      var vEl = $(t.id === 'bgPx' ? '#bgPxVal' : (t.id === 'bgPy' ? '#bgPyVal' : '#bgZoomVal'));
      if (vEl) {
        var nv = parseInt(t.value, 10);
        vEl.textContent = vk === 'zoom' ? nv + '%' : ((nv > 0 ? '+' : '') + nv + '%');
      }
    }
    /* 旧版单条自定义模板输入已由「自定义引擎」列表（增删改）取代 */
  });

  $('#fileBookmark').addEventListener('change', function(){
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    window.Binix.bookmarks.handleFile(f);
  });
  $('#fileJson').addEventListener('change', function(){
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    var fr = new FileReader();
    fr.onload = function(){ importData(String(fr.result)); };
    fr.onerror = function(){ toast('配置文件读取失败'); };
    fr.readAsText(f, 'utf-8');
  });
  $('#fileImage').addEventListener('change', function(){
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type)) { toast('请选择图片文件'); return; }
    useMediaFile(f, 'image');
  });
  $('#fileVideo').addEventListener('change', function(){
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    if (!/^video\//.test(f.type)) { toast('请选择视频文件'); return; }
    useMediaFile(f, 'video');
  });

  /* V1.2.3 简洁模式入口：顶部问候语行单击切换（键盘 Enter / 空格等价），
     触摸与鼠标走同一路径，避免出现两套状态判断 */
  var topLine = $('#topLine');
  if (topLine) {
    topLine.addEventListener('click', function(e){
      e.preventDefault();
      zenSet(!zenIsOn());
    });
    topLine.addEventListener('keydown', function(e){
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        e.stopPropagation();
        zenSet(!zenIsOn());
      }
    });
  }

  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape') {
      try { if (engineIsOpen()) closeEngineMenu(true); } catch (err) {}
      closeMenu();
      var zenModalOpen = $('#modal').classList.contains('show');
      var zenDrawerOpen = $('#drawerOverlay').classList.contains('show');
      if (zenModalOpen) closeModal();
      if (zenDrawerOpen) closeDrawer();
      /* V1.2.3：弹窗 / 抽屉先各关一层，本轮没有可关的浮层时才退出简洁模式。
         搜索联想面板与引擎菜单在 js/ui.js 的输入框 keydown 里已 stopImmediatePropagation，
         因此「面板开着按 Esc」只会收面板，不会连带退出简洁模式 */
      if (!zenModalOpen && !zenDrawerOpen) zenExitByEsc();
      return;
    }
    var tag = (e.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (!typing && e.key === '/') { e.preventDefault(); $('#q').focus(); return; }
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'k') { e.preventDefault(); $('#q').focus(); return; }
    if (e.key === 'Enter' && tag === 'input' && $('#modal').classList.contains('show')) $('#modalOk').click();
  });
  document.addEventListener('click', function(e){
    if (!e.target.closest || !e.target.closest('#ctx')) closeMenu();
  }, false);

  /* V1.2.4：记录磁贴单击，作为简洁模式「最近点击」权重的唯一数据来源。
     覆盖常规网格（a.tile）与简洁模式磁贴（a.zen-tile）两种节点；
     挂在捕获阶段且只做读取与本地计数，不阻止冒泡、不 preventDefault，
     因此 tiles.js 的打开 / 拖拽 / 多选判定与文件夹磁贴行为完全不受影响。
     协议过滤在 zenNoteClick 内完成（chrome:// / edge:// / about: 等不计入） */
  document.addEventListener('click', function(e){
    try {
      var t = e.target;
      var a = (t && t.closest) ? t.closest('a.tile,a.zen-tile') : null;
      if (!a) return;
      var url = a.getAttribute('href') || '';
      if (!url || url.charAt(0) === '#' || /^javascript:/i.test(url)) return;
      var title = '';
      var id = a.getAttribute('data-id');
      if (id && typeof state !== 'undefined' && state.links) {
        for (var i = 0; i < state.links.length; i++) {
          if (state.links[i] && state.links[i].id === id) { title = state.links[i].title || ''; break; }
        }
      }
      if (!title) {
        var n = a.querySelector ? a.querySelector('.tile-name') : null;
        if (n) title = (n.textContent || '').replace(/\s+/g, ' ').trim();
      }
      zenNoteClick(url, title);
    } catch (err) {}
  }, true);

  if (mq.addEventListener) mq.addEventListener('change', function(){ if (state.theme === 'auto') applyTheme(); });

  /* 批量操作：入口按钮「批量操作」、浮动操作条各按钮与 Esc 退出 */
  if (window.Binix.batch) window.Binix.batch.bind();
}

/* ================= V1.2.3 / V1.2.4 简洁模式（Zen） =================
 * 需求（V1.2.3）：单击顶部问候语行后，页面只保留该行与搜索框并成组居中，其余元素隐藏；
 *                再次单击或按 Esc 退出并完整复原；状态持久化，刷新后保持上次模式。
 * 需求（V1.2.4）：①整组改为「水平居中 + 垂直靠上」（视口 27%，落在 26%–32% 区间）；
 *                ②组下方展示最多 6 个「最近点击 + 经常访问」磁贴，点击直接打开；
 *                ③进入 / 退出各有平滑过渡动画，退出动画结束后才彻底复原；
 *                ④prefers-reduced-motion 下关闭全部动画。
 * 实现要点：
 *   1) 布局只切换 body 上的 .zen class（样式全部在 css/layout.css 的 body.zen 段落），
 *      不写内联样式、不改 DOM 结构、不重排节点；动画只用 Web Animations API 叠加
 *      transform / opacity，结束即 cancel 并清空内联，因此不存在残留变形；
 *   2) 独立存储键 ZEN_KEY / ZEN_CLICK_KEY，不写进扩展主状态 binixovo.tab.v1，
 *      避免影响 popup / 收纳 / 主题等既有模块的状态结构与旧数据兼容；
 *   3) 进入时先收掉可能压住页面的浮层（多选模式、文件夹浮层、引擎菜单）；
 *   4) 动画期间 DOM 与布局结构保持不变（退出动画阶段仍是 .zen 布局，元素被 transform
 *      拉回常规位置），动画结束的同一个 task 内才移除 .zen，故不会出现闪跳；
 *   5) 重复切换： zenStopAnims() 统一 cancel 全部动画并清理内联样式，
 *      目标状态由 zenWant 记录，与 body.zen 解耦，因而不论在哪个阶段点击都只有一个结果。
 * 两种模式下搜索框是同一个 DOM 实例，故引擎切换、联想词、深色主题、窗口缩放
 * 全部沿用原有代码路径，无需额外分支。 */
var ZEN_KEY = 'binixovo.tab.zen.v1';              /* 简洁模式开关（'1' / '0'），独立前缀不与扩展状态键冲突 */
var ZEN_CLICK_KEY = 'binixovo.tab.zen.clicks.v1'; /* 磁贴点击累积记录（最近点击排序依据），独立前缀 */
var ZEN_CLICK_MAX = 60;                           /* 点击记录保留条数上限，超限按最后点击时间淘汰 */
var ZEN_TILE_MAX = 18;                          /* V1.3.0：磁贴区可滚动，上限从 6 提到 18 */                             /* 简洁模式磁贴数上限（需求规定最多 6 个） */
var ZEN_MS = 380;                                 /* V1.2.6 主时间轴：整组位移/缩放/淡入、次要层淡出、磁贴错峰上浮共用同一时长 */
var ZEN_TILE_STAGGER = 30;                        /* 磁贴错峰步长：每条 delay 都从总时长里扣，末端与主线同帧收尾 */
var ZEN_EASE = 'cubic-bezier(.22,1,.36,1)';       /* 全流程唯一缓动曲线：所有元素、正反两个方向共用 */
var ZEN_SUB_SEL = '.sidebar, .content, #batchBar'; /* 随整组同步淡出的次要层：侧栏 / 内容区（工具条+磁贴网格+空态）/ 批量浮条 */
var ZEN_OPEN_PROTO = /^(https?|ftp|file):/i;      /* 只有可真正打开的协议才进磁贴（chrome:// / edge:// / about: 等一律排除） */
var zenWant = false;                              /* 目标状态：与 body.zen 解耦，退出动画进行中即视为已关闭 */
var zenAnims = [];                                /* 当前活跃动画，切换时统一 cancel，避免叠加错位 */
var zenAnimSeq = 0;                               /* 动画代次：被新切换打断的旧回调据此作废 */
var zenHistSeq = 0;                               /* 历史查询代次：避免旧回调覆盖新结果 */
var zenStyled = [];                               /* 本轮写过内联样式的元素台账，收尾时统一清理 */
function zenIsOn(){
  return zenWant;
}
function zenStored(){
  try { return localStorage.getItem(ZEN_KEY) === '1'; } catch (e) { return false; }
}
function zenCanAnimate(){
  try { return typeof Element !== 'undefined' && !!Element.prototype && typeof Element.prototype.animate === 'function'; }
  catch (e) { return false; }
}
function zenReduced(){
  try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  catch (e) { return false; }
}
/* 打断并清理全部进行中的动画：cancel + 清内联 + 复位 body 上的过渡标记。
 * 任何一次切换（进入 / 退出 / 重复点击）都先走这里，保证不会有两组动画同时改写同一元素。
 * V1.2.6 改进：cancel 之前先 commitStyles()，把「当前这一帧」的 transform / opacity 落到内联样式，
 * 于是元素视觉停在被打断的位置、不会跳回基线；紧接着的编排把这份残留值当起始帧，实现续播。 */
function zenStopAnims(){
  zenAnimSeq++;
  for (var i = 0; i < zenAnims.length; i++) {
    var a = zenAnims[i];
    try { if (a.commitStyles) a.commitStyles(); } catch (e) {}
    try { a.cancel(); } catch (e) {}
  }
  zenAnims = [];
  var body = document.body;
  if (body) body.classList.remove('zen-fadein');
  return zenAnimSeq;
}
function zenPlay(el, frames, opts){
  if (!el || !zenCanAnimate()) return null;
  try {
    var a = el.animate(frames, opts);
    a.__el = el;
    zenTrack(el);
    zenAnims.push(a);
    var drop = function(){ var i = zenAnims.indexOf(a); if (i >= 0) zenAnims.splice(i, 1); };
    var total = (opts && opts.duration ? opts.duration : 0) + (opts && opts.delay ? opts.delay : 0) + 80;
    if (a.finished && a.finished.then) a.finished.then(drop, function(){});
    else setTimeout(drop, total);
    return a;
  } catch (e) { return null; }
}

/* ---------- V1.2.6 内联样式台账与视觉快照 ---------- */
/* 记录本轮被写过内联样式的元素（hero / 次要层 / 磁贴），动画结束后统一清理，杜绝残留变形影响下一次编排 */
function zenTrack(el){
  if (!el || !el.style) return;
  if (zenStyled.indexOf(el) < 0) zenStyled.push(el);
}
/* 解冻次要层：只摘掉几何类内联（fixed 定位锁），保留 opacity / transform 供打断后续播 */
function zenUnfreezeSubs(){
  var props = ['position','left','top','right','bottom','width','height','margin','z-index','pointer-events','overflow'];
  for (var i = 0; i < zenStyled.length; i++) {
    var el = zenStyled[i];
    if (!el || !el.style) continue;
    for (var j = 0; j < props.length; j++) { try { el.style.removeProperty(props[j]); } catch (e) {} }
  }
}
function zenClearInline(){
  for (var i = 0; i < zenStyled.length; i++) {
    var el = zenStyled[i];
    if (!el || !el.style) continue;
    var props = ['transform', 'opacity', 'position', 'left', 'top', 'right', 'bottom',
                 'width', 'height', 'margin', 'z-index', 'pointer-events', 'will-change',
                 'overflow'];
    for (var j = 0; j < props.length; j++) { try { el.style.removeProperty(props[j]); } catch (e) {} }
  }
  zenStyled = [];
}
/* 读元素当前「视觉」变换与透明度：打断后重播时以它为起始帧，从当前状态续播而不是从零重来 */
/* 只取缩放分量：被打断时元素的 transform 是完整 matrix（已含位移），
   若整串拿来做起点，displacement 会和 translate 补偿叠加相互抵消，视觉上直接瞬移 */
function zenScaleOf(tf){
  if (!tf || tf === 'none') return 1;
  var m = /^matrix\(([-\d.]+),/.exec(tf);
  if (m) { var v = parseFloat(m[1]); return isFinite(v) && v > 0 ? v : 1; }
  var s2 = /^scale\(([-\d.]+)/.exec(tf);
  if (s2) { var v2 = parseFloat(s2[1]); return isFinite(v2) && v2 > 0 ? v2 : 1; }
  return 1;
}

function zenVisual(el){
  var tf = 'none', op = 1;
  try {
    var cs = window.getComputedStyle(el);
    if (cs) {
      tf = cs.transform || 'none';
      var v = parseFloat(cs.opacity);
      if (!isNaN(v)) op = v;
    }
  } catch (e) {}
  return { tf: tf, op: op };
}

/* ---------- V1.2.4 磁贴数据源：本地点击记录 + chrome.history ---------- */
function zenReadClicks(){
  try {
    var o = JSON.parse(localStorage.getItem(ZEN_CLICK_KEY) || '{}');
    if (!o || typeof o !== 'object' || o instanceof Array) return {};
    return o;
  } catch (e) { return {}; }
}
function zenUrlKey(url){
  try {
    var u = new URL(url);
    var host = String(u.hostname || '').toLowerCase().replace(/^www\./, '');
    return host + u.pathname.replace(/\/+$/, '') + (u.search || '');
  } catch (e) { return ''; }
}
function zenHost(url){
  try { return String(new URL(url).hostname || '').toLowerCase().replace(/^www\./, ''); }
  catch (e) { return ''; }
}
/* 记录一次成功打开（磁贴单击 / 常规磁贴单击都走这里），用于「最近点击」权重 */
function zenNoteClick(url, title){
  if (!url || !ZEN_OPEN_PROTO.test(url)) return;
  var key = zenUrlKey(url);
  if (!key) return;
  var map = zenReadClicks();
  var rec = map[key];
  if (!rec || typeof rec !== 'object') rec = { c: 0, t: 0, title: '' };
  rec.c = (rec.c || 0) + 1;
  rec.t = Date.now();
  rec.url = url;
  if (title) rec.title = String(title).slice(0, 120);
  map[key] = rec;
  var keys = Object.keys(map);
  if (keys.length > ZEN_CLICK_MAX) {
    keys.sort(function(a, b){ return (map[a] && map[a].t ? map[a].t : 0) - (map[b] && map[b].t ? map[b].t : 0); });
    var cut = keys.length - ZEN_CLICK_MAX;
    for (var i = 0; i < cut; i++) delete map[keys[i]];
  }
  try { localStorage.setItem(ZEN_CLICK_KEY, JSON.stringify(map)); } catch (e) {}
}
/* 合并「本地点击」与「历史访问」两个来源：
 *   同一 URL 归一化后（去 www、去末尾斜杠、保留 query）合并为一条，
 *   权重 = 本地点击数×3 + 历史访问次数×0.4 + 地址栏直接输入次数×0.8，
 *   再乘以时间衰减（7 天半衰：0.35 + 0.65·e^(-小时/168)），
 *   即「点得多、访得勤、最近还用过」的排在前面。 */
function zenCollect(localMap, histItems){
  var pool = Object.create(null);
  var order = [];
  function add(url, title, localC, histC, lastT, typedC){
    if (!url || !ZEN_OPEN_PROTO.test(url)) return;
    var key = zenUrlKey(url);
    if (!key) return;
    var it = pool[key];
    if (!it) { it = { key: key, url: url, title: '', local: 0, hist: 0, typed: 0, last: 0 }; pool[key] = it; order.push(it); }
    it.local += localC || 0;
    it.hist += histC || 0;
    it.typed += typedC || 0;
    if (title && !it.title) it.title = String(title);
    if ((lastT || 0) > it.last) { it.last = lastT; it.url = url; }
  }
  Object.keys(localMap).forEach(function(k){
    var r = localMap[k] || {};
    var u = r.url || ('http://' + k);
    add(u, r.title, (r.c || 1), 0, r.t || 0, 0);
  });
  (histItems || []).forEach(function(h){
    if (!h) return;
    add(h.url, h.title, 0, h.visitCount || 1, h.lastVisitTime || 0, h.typedCount || 0);
  });
  var now = Date.now();
  for (var i = 0; i < order.length; i++) {
    var it = order[i];
    var base = Math.min(it.local, 12) * 3 + Math.min(it.hist, 60) * 0.4 + Math.min(it.typed, 5) * 0.8;
    var ageH = it.last ? (now - it.last) / 3600000 : 720;
    it.score = base * (0.35 + 0.65 * Math.exp(-ageH / 168));
  }
  order.sort(function(a, b){ return (b.score - a.score) || (b.last - a.last); });
  return order;
}
/* 选出最多 max 条：先按「同站点最多 2 条」保证站点多样性，条数不足时再放宽补足，
 * 因此「有多少显多少」，绝不会为了凑数造假条目，也不会被单一站点占满。 */
function zenSelect(list, max){
  var out = [];
  var hostN = Object.create(null);
  var i, it, h;
  for (i = 0; i < list.length && out.length < max; i++) {
    it = list[i];
    h = zenHost(it.url);
    if ((hostN[h] || 0) >= 2) continue;
    hostN[h] = (hostN[h] || 0) + 1;
    out.push(it);
  }
  if (out.length < max) {
    for (i = 0; i < list.length && out.length < max; i++) {
      it = list[i];
      if (out.indexOf(it) >= 0) continue;
      out.push(it);
    }
  }
  return out;
}
function zenTileNode(it){
  var host = zenHost(it.url);
  var title = String(it.title || host || it.url || '').replace(/\s+/g, ' ').trim() || host || '未命名';
  var a = document.createElement('a');
  a.className = 'zen-tile';
  a.href = it.url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.setAttribute('role', 'listitem');
  a.setAttribute('data-url', it.url);
  a.title = title + '  ·  ' + it.url;
  var c = colorOf(host || title);
  a.style.setProperty('--c1', c[0]);
  a.style.setProperty('--c2', c[1]);
  var ico = document.createElement('span');
  ico.className = 'tile-ico';
  var b = document.createElement('b');
  b.textContent = (title.charAt(0) || '?').toUpperCase();
  ico.appendChild(b);
  /* 站点图标走扩展内置 favicon 通道（manifest 已声明 favicon 权限）；
     任何失败（无权限 / 站点无图标）都只是不显示图片，首字母徽章兜底，不产生空白块 */
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
      var img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.src = chrome.runtime.getURL('/_favicon/?pageUrl=' + encodeURIComponent(it.url) + '&size=32');
      img.addEventListener('load', function(){ if (img.naturalWidth > 0) ico.classList.add('has-img'); else img.remove(); });
      img.addEventListener('error', function(){ img.remove(); });
      ico.appendChild(img);
    }
  } catch (e) {}
  var name = document.createElement('span');
  name.className = 'tile-name';
  name.textContent = title;
  a.appendChild(ico);
  a.appendChild(name);
  return a;
}
function zenPaintTiles(box, list, stagger, baseDelay, total){
  var picked = zenSelect(list, ZEN_TILE_MAX);
  box.innerHTML = '';
  if (!picked.length) return;
  for (var i = 0; i < picked.length; i++) box.appendChild(zenTileNode(picked[i]));
  if (zenReduced()) return;
  /* 错峰但共用一条时间轴：delay 越大剩余时长越短，最后一个磁贴与整组在同一帧收尾，
   * 不会出现「整组已经停稳、磁贴还在往上飘」的错拍 */
  var span = total || ZEN_MS;
  var tiles = box.querySelectorAll('.zen-tile');
  for (var j = 0; j < tiles.length; j++) {
    var delay = (baseDelay || 0) + (stagger ? j * ZEN_TILE_STAGGER : 0);
    /* V1.3.0：磁贴上限提到 18 后固定步长不再够用，delay 必须钳在「总时长 - 最短时长」内，
     * 否则最后几块会越过主线时间轴，破坏「末帧与整组同帧收尾」的一致性 */
    var capDelay = Math.max(0, span - 120);
    if (delay > capDelay) delay = capDelay;
    var dur = Math.max(120, span - delay);
    zenPlay(tiles[j], [
      { opacity: 0, transform: 'translateY(10px)' },
      { opacity: 1, transform: 'none' }
    ], { duration: dur, delay: delay, easing: ZEN_EASE, fill: 'backwards' });
  }
}
/* 渲染磁贴：先用本地点击记录立即出图（毫秒级、无权限依赖），
 * 历史查询回来后再用合并结果重排一次；无历史权限或查询失败时自然停留在本地记录上，
 * 两条来源都为空则不渲染任何磁贴（容器 :empty 不占位）。 */
function zenRenderTiles(stagger, baseDelay, total){
  var box = document.getElementById('zenTiles');
  if (!box) return;
  var localMap = zenReadClicks();
  zenPaintTiles(box, zenCollect(localMap, []), stagger, baseDelay, total);
  var seq = ++zenHistSeq;
  try {
    if (typeof chrome !== 'undefined' && chrome.history && typeof chrome.history.search === 'function') {
      chrome.history.search({ text: '', startTime: Date.now() - 30 * 86400000, maxResults: 200 }, function(items){
        try { if (chrome.runtime && chrome.runtime.lastError) return; } catch (e) {}
        if (seq !== zenHistSeq) return;          /* 已被更新的一轮渲染取代，丢弃旧结果 */
        if (!items || !items.length) return;
        if (!zenIsOn()) return;                  /* 已退出简洁模式，不必再动不可见的 DOM */
        var live = document.getElementById('zenTiles');
        if (!live) return;
        zenPaintTiles(live, zenCollect(localMap, items), false, 0, 240);
      });
    }
  } catch (e) {}
}
function zenClearTiles(){
  zenHistSeq++;
  var box = document.getElementById('zenTiles');
  if (box) box.innerHTML = '';
}

/* ---------- 进入 / 退出动画编排（V1.2.6：单一时间轴） ---------- */
/* 次要层取值：侧栏、内容区（工具条 + 磁贴网格 + 空态）、批量浮条。
 * 只取真实参与排版且当前有尺寸的节点，隐藏的浮层（如未进入批量模式时的 #batchBar）直接跳过，
 * 既不会被「拽出来闪一下」，也不会让零尺寸矩形污染 FLIP 的位移计算。 */
function zenSubs(){
  var out = [];
  try {
    var list = document.querySelectorAll(ZEN_SUB_SEL);
    for (var i = 0; i < list.length; i++) out.push(list[i]);
  } catch (e) {}
  return out;
}
/* 进入专用：把次要层冻结在原视觉位置，改成 fixed 并用实测矩形锁死几何。
 * 必须脱离文档流的唯一理由：切到 zen-lay 后 .app 变单列，仍在流里的侧栏会占掉第一行、
 * 把 hero 整组推到下面，FLIP 的终点就错了。冻结后它们既不占栅格，也留在原地，
 * 可以配合 opacity / transform 与整组同节拍淡出。
 * 退出方向不冻结：那时需要的是「文档流原样」，冻结反而会改变 main 的内部高度，
 * 让 hero 的终点位置失真，故退出改为保流 + 预置 opacity:0 的写法（见 zenExitAnim）。 */
function zenFreezeSubs(carry){
  var subs = zenSubs();
  var out = [];
  for (var i = 0; i < subs.length; i++) {
    var el = subs[i];
    var r = null;
    try { r = el.getBoundingClientRect(); } catch (e) {}
    if (!r || (!r.width && !r.height)) continue;
    var v = zenVisual(el);
    if (carry && isFinite(carry[i])) v = { tf: v.tf, op: carry[i] };
    el.style.opacity = String(v.op);
    zenTrack(el);
    el.style.position = 'fixed';
    el.style.left = r.left + 'px';
    el.style.top = r.top + 'px';
    el.style.width = r.width + 'px';
    el.style.height = r.height + 'px';
    el.style.margin = '0';
    el.style.zIndex = '1';
    el.style.pointerEvents = 'none';
    el.style.overflow = 'hidden';          /* 锁死高度后裁掉溢出内容，淡出过程中不露出被截断的边角 */
    el.style.willChange = 'transform,opacity';
    out.push({ el: el, op: v.op });
  }
  return out;
}
/* 磁贴退场：与主线同一条时间轴、同一缓动 */
function zenFadeTilesOut(){
  var box = document.getElementById('zenTiles');
  if (!box) return;
  var tiles = box.querySelectorAll('.zen-tile');
  for (var i = 0; i < tiles.length; i++) {
    zenPlay(tiles[i], [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(6px)' }
    ], { duration: ZEN_MS, easing: ZEN_EASE, fill: 'forwards' });
  }
}
/* 不走动画的通道：reduced-motion / 无 Web Animations / 启动静默恢复。
 * 一帧过渡都不播，直接落到终态，并确保不留任何内联残值。 */
function zenNoAnim(on){
  var body = document.body;
  if (!body) return;
  zenStopAnims();
  body.classList.remove('zen-lay');
  body.classList.toggle('zen', !!on);
  zenClearInline();
  if (on) zenRenderTiles(false, 0, 0); else zenClearTiles();
}

/* 进入：量常规布局下整组的位置 → 冻结次要层 → 切 zen-lay（只换布局、不隐藏）并渲染磁贴 →
 * 量新位置 → 用「反向位移 + 微缩放 + 淡入」把整组滑过去，同时次要层同步淡出、轻微下移。
 * 所有动画在同一 task 内创建、同一 duration、同一 easing，因此天然共用一条时间轴。 */
function zenEnterAnim(){
  zenStopAnims();
  var body = document.body;
  var hero = document.querySelector('.hero');
  if (!body || !hero || !zenCanAnimate()) { zenNoAnim(true); return; }
  var seq = zenAnimSeq;
  var hv = zenVisual(hero);                /* 打断续播的起点：当前视觉 transform / opacity */
  var vis = hero.getBoundingClientRect();  /* 必须在摘类之前量：旧布局 + 已提交的 transform = 用户此刻真正看到的位置 */
  body.classList.remove('zen-lay');        /* 起点必须是常规布局（含上一次被打断留下的状态） */
  body.classList.remove('zen');
  /* 次要层同样先记下当前视觉不透明度，清内联后原值回填，打断时从半透明接着淡出而不是跳回 1 */
  var raw = zenSubs();
  var carryIn = [];
  for (var q = 0; q < raw.length; q++) { carryIn.push(parseFloat(raw[q].style.opacity)); }
  zenClearInline();                        /* 摘掉上一轮残留的冻结与位移，回到纯文档流再量；同一 task 内不绘制 */
  zenTrack(hero);
  var subs = zenFreezeSubs(carryIn);
  body.classList.add('zen-lay');           /* 只切布局，不隐藏任何元素 */
  zenRenderTiles(true, 0, ZEN_MS);         /* 磁贴先进 DOM，hero 高度才包含它们，位移量才准确 */
  var last = hero.getBoundingClientRect();
  var dx = Math.round(vis.left - last.left);  /* 旧视觉位置 → 新布局位置：打断时也从眼皮底下的位置续播 */
  var dy = Math.round(vis.top - last.top);
  var sc0 = zenScaleOf(hv.tf);
  /* 常规态没有缩放时给一点入场缩放；被打断则沿用当前值，不让缩放回退 */
  var base = (sc0 >= 1) ? 'scale(.985)' : 'scale(' + sc0 + ')';
  var startOp = hv.op < 1 ? hv.op : .5;
  var stf = 'translate(' + dx + 'px,' + dy + 'px) ' + base;
  hero.style.willChange = 'transform,opacity';
  /* 先把起点写成内联样式再启动动画：WAAPI 的起始帧要到首个合成帧才生效，
     中间这段时间元素会以终点布局位置露一下，正是首帧跳变的来源 */
  hero.style.transform = stf;
  hero.style.opacity = String(startOp);
  var a = zenPlay(hero, [
    { transform: stf, opacity: startOp },
    { transform: 'translate(0,0) scale(1)', opacity: 1 }
  ], { duration: ZEN_MS, easing: ZEN_EASE, fill: 'forwards' });
  for (var i = 0; i < subs.length; i++) {
    zenPlay(subs[i].el, [
      { opacity: subs[i].op, transform: 'none' },
      { opacity: 0, transform: 'translateY(8px)' }
    ], { duration: ZEN_MS, easing: ZEN_EASE, fill: 'forwards' });
  }
  var done = function(){
    if (seq !== zenAnimSeq) return;        /* 中途又被切换：交给新一轮收口，这里什么都不做 */
    if (a) { try { a.cancel(); } catch (e) {} }
    body.classList.remove('zen-lay');
    body.classList.add('zen');             /* 布局规则与 zen-lay 完全一致，仅多一层 display:none */
    zenClearInline();
  };
  if (a && a.finished && a.finished.then) a.finished.then(done, function(){});
  else setTimeout(done, ZEN_MS + 20);
}

/* 退出：量简洁布局下的视觉位置 → 回常规布局（次要层同时恢复显示与占位）→
 * 同一 task 内把次要层压到 opacity:0 → 量整组终点 → 反向位移补偿，次要层与磁贴同轴淡入 / 淡出。
 * 这里刻意不冻结次要层：常规布局复用同一套文档流，hero 的终点位置必须按「真实布局」量，
 * 一旦把它们改成 fixed 脱离文档流，main 的内部高度就变了，终点会算偏、收尾必然跳一下。 */
function zenExitAnim(){
  zenStopAnims();
  var body = document.body;
  var hero = document.querySelector('.hero');
  if (!body || !hero || !zenCanAnimate()) { zenNoAnim(false); return; }
  var seq = zenAnimSeq;
  var hv = zenVisual(hero);
  var first = hero.getBoundingClientRect();
  /* 打断续播：次要层当前视觉不透明度由 zenStopAnims 的 commitStyles 落在内联上，
     下面按该值起跳，进入没跑完就退出时不会出现 0.6→0 的硬跳 */
  var all = zenSubs();
  body.classList.remove('zen');            /* 回常规布局：同一 task 内不绘制，用户看不到这一步 */
  body.classList.remove('zen-lay');
  zenUnfreezeSubs();                       /* 先解除 fixed 冻结，否则固定定位残留会让布局错位 */
  var subs = [];
  for (var k = 0; k < all.length; k++) {
    var el = all[k];
    var r = null;
    try { r = el.getBoundingClientRect(); } catch (e) {}
    if (!r || (!r.width && !r.height)) continue;
    zenTrack(el);
    var v = parseFloat(el.style.opacity);
    el.style.opacity = String(isFinite(v) ? v : 0);   /* display 刚从 none 恢复：保持当前值，缺省压 0 防闪 */
    el.style.willChange = 'transform,opacity';
    subs.push(el);
  }
  hero.style.removeProperty('transform');
  hero.style.removeProperty('opacity');
  zenTrack(hero);
  var last = hero.getBoundingClientRect();
  var dx = Math.round(first.left - last.left);
  var dy = Math.round(first.top - last.top);
  var base = 'scale(' + zenScaleOf(hv.tf) + ')';
  var startOp = hv.op < 1 ? hv.op : 1;
  var stf = 'translate(' + dx + 'px,' + dy + 'px) ' + base;
  hero.style.willChange = 'transform,opacity';
  hero.style.transform = stf;              /* 同上：起点先落内联，首帧不跳 */
  hero.style.opacity = String(startOp);
  zenFadeTilesOut();
  var a = zenPlay(hero, [
    { transform: stf, opacity: startOp },
    { transform: 'translate(0,0) scale(1)', opacity: 1 }
  ], { duration: ZEN_MS, easing: ZEN_EASE, fill: 'forwards' });
  for (var i2 = 0; i2 < subs.length; i2++) {
    var el2 = subs[i2];
    var st2 = parseFloat(el2.style.opacity);
    if (!isFinite(st2)) st2 = 0;
    var stf2 = el2.style.transform || 'translateY(8px)';
    el2.style.transform = stf2;
    zenPlay(el2, [
      { opacity: st2, transform: stf2 },
      { opacity: 1, transform: 'none' }
    ], { duration: ZEN_MS, easing: ZEN_EASE, fill: 'forwards' });
  }
  var done = function(){
    if (seq !== zenAnimSeq) return;
    if (a) { try { a.cancel(); } catch (e) {} }
    zenClearTiles();
    zenClearInline();                      /* 清内联即恢复常态：末帧已与常规布局重合，交接无跳变 */
  };
  if (a && a.finished && a.finished.then) a.finished.then(done, function(){});
  else setTimeout(done, ZEN_MS + 20);
}

/* silent=true 用于启动恢复：不弹 toast，避免每次新开标签页都打扰用户 */
function zenSet(on, silent){
  var want = !!on;
  var body = document.body;
  if (!body) return;
  if (want) {
    try { if (window.Binix.batch && window.Binix.batch.isActive()) window.Binix.batch.exit(); } catch (e) {}
    try { if (typeof closeFolder === 'function' && typeof folderOpenId !== 'undefined' && folderOpenId) closeFolder(); } catch (e) {}
    try { if (engineIsOpen()) closeEngineMenu(true); } catch (e) {}
  }
  zenWant = want;
  var line = document.getElementById('topLine');
  if (line) line.setAttribute('aria-pressed', want ? 'true' : 'false');
  try { localStorage.setItem(ZEN_KEY, want ? '1' : '0'); } catch (e) {}
  var animated = !silent && !zenReduced() && zenCanAnimate();
  if (!animated) {
    zenNoAnim(want);
  } else if (want) {
    zenEnterAnim();
  } else {
    zenExitAnim();
  }
  if (!silent) toast(want ? '简洁模式：再次单击问候语或按 Esc 退出' : '已退出简洁模式，页面已复原');
}
/* Esc 专用入口：只在「确实处于简洁模式」时退出，正常模式下按 Esc 行为不变 */
function zenExitByEsc(){
  if (zenIsOn()) zenSet(false);
}

/* ================= init ================= */
function init(){
  applyTheme();
  applyTileSize();
  syncEngineBtn();
  /* 左上角头像区（头像渲染 + 个人资料弹窗）；失败不影响主流程 */
  try { if (window.Binix.profile) window.Binix.profile.init(); } catch (e) {}
  try { window.Binix.freelayout.normalize(); } catch (e) {}
  try { window.Binix.freelayout.bindGrid($('#grid')); } catch (e) {}
  try { icoLoadLocal(); } catch (e) {}
  try { icoLoadUrl(); } catch (e) {}
  render();
  /* V1.2.0：收纳管理模块（时间范围选择器 / 全部还原 / 回收站入口）在首次渲染之后初始化，
     因为它的空态与计数依赖 #cats 已渲染；失败不影响主流程 */
  try { if (window.Binix.collect) window.Binix.collect.init(); } catch (e) {}
  try { icoLoadDB(); } catch (e) {}
  applyBg();
  tick();
  setInterval(tick, 20000);
  bind();
  /* V1.2.3：恢复上次的简洁模式状态。放在 bind() 之后，保证入口与其它模块绑定就绪；
     silent 传 true，刷新后不重复弹提示；失败不影响主流程 */
  try { zenSet(zenStored(), true); } catch (e) {}
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

/* ---- 命名空间登记（便于调试与外部扩展） ---- */
window.Binix = window.Binix || {};
window.Binix.app = { init: init, bind: bind };

/* ================= 三组拖拽交互绑定（分类排序 / 磁贴拖入分类 / 磁贴合并成文件夹） =================
 * 说明：dragId / catDragId / dragKind 由 tiles.js 在全局声明，此处直接复用同一套拖拽状态。 */
var folderDrag = null;   /* 从文件夹浮层拖出条目时的 {fid,iid} */

function clearCatHints(){
  $$('#cats .cat').forEach(function(el){ el.classList.remove('drop-hover', 'drop-pos-before', 'drop-pos-after', 'drop-upgrade', 'drop-bad'); });
  /* V1.2.0：批次子项的落点高亮与「非法落点」提示一并清理 */
  $$('#cats .cat-batch').forEach(function(el){ el.classList.remove('drop-batch', 'drop-bad'); });
  var c = $('#cats');
  if (c) c.classList.remove('drop-upgrade', 'drop-bad');
}

/* V1.2.0 收纳拖拽协作：collect 模块可能尚未加载（理论上不会），统一做空值保护 */
function COL(){ return (window.Binix && window.Binix.collect) || null; }
function batchElOf(e){ return e.target && e.target.closest ? e.target.closest('.cat-batch') : null; }

function bindDragFeatures(){
  var catsEl = $('#cats');
  if (!catsEl) return;

  /* ① 侧栏分类拖拽排序：「全部」固定首位，不可拖、不可作为落点 */
  catsEl.addEventListener('dragstart', function(e){
    /* V1.2.0：拖起批次子项 = 待升级为独立顶级分类（或与同分类其它批次换位）。
       必须在分类判定之前拦截：.cat-batch 不是 .cat 的子节点，这里显式接管。 */
    var be = batchElOf(e);
    if (be) {
      var bcid = be.getAttribute('data-batchcat');
      var bkey = be.getAttribute('data-batch');
      var C0 = COL();
      if (!C0 || !bcid || !bkey) { e.preventDefault(); return; }
      if (C0.isLocked(C0.tidBatch(bcid, bkey))) { e.preventDefault(); toast('该批次已锁定，请先解锁再拖出'); return; }
      C0.dragBatch({ catId: bcid, key: bkey });
      dragKind = 'batch';
      dragId = null;
      be.classList.add('dragging-cat');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', bkey); } catch (err) {}
      }
      return;
    }
    var el = e.target.closest ? e.target.closest('.cat') : null;
    if (!el) return;
    var id = el.getAttribute('data-cat');
    if (!id || id === 'all') { e.preventDefault(); return; }   /* 「全部」不可拖拽 */
    catDragId = id;
    dragKind = 'cat';
    el.classList.add('dragging-cat');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', id); } catch (err) {}
    }
  });
  catsEl.addEventListener('dragover', function(e){
    var C1 = COL();
    var bEl = batchElOf(e);
    var el = e.target.closest ? e.target.closest('.cat') : null;
    var cid = el ? el.getAttribute('data-cat') : null;

    /* ① 批次子项作为落点：磁贴拖入 → 归入该批次；分类拖入 → 降级为该批次；批次拖入 → 同分类换位 */
    if (bEl && C1) {
      var tcid = bEl.getAttribute('data-batchcat');
      var tkey = bEl.getAttribute('data-batch');
      var d = C1.dragBatch();
      var ok = false, why = '';
      if (tcid && tkey) {
        if (dragKind === 'link' && dragId) {
          ok = !C1.isLocked(C1.tidBatch(tcid, tkey));
          why = '目标批次已锁定，无法接收磁贴';
        } else if (dragKind === 'cat' && catDragId) {
          ok = !C1.isLocked(C1.tidCat(catDragId)) && !C1.isLocked(C1.tidBatch(tcid, tkey));
          why = C1.isLocked(C1.tidCat(catDragId)) ? '该分类已锁定，请先解锁再拖入' : '目标批次已锁定，无法降级';
        } else if (dragKind === 'batch' && d) {
          ok = d.catId === tcid && d.key !== tkey;
          why = ok ? '' : '只能与同一「临时收纳」下的其它批次交换位置';
        }
      }
      clearCatHints();
      if (ok) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        bEl.classList.add('drop-batch');
      } else if (why) {
        bEl.classList.add('drop-bad');
        bEl.setAttribute('data-dnd-why', why);
      }
      return;
    }

    /* ② 批次拖到分类区域（侧栏空白或普通分类行）→ 升级为独立顶级分类；
       「全部」行与其它非法落点必须拦截，不允许静默升级 */
    if (dragKind === 'batch' && C1 && C1.dragBatch()) {
      var legalUp = !el || (cid && cid !== 'all');
      clearCatHints();
      if (legalUp) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        catsEl.classList.add('drop-upgrade');
        if (el && cid) el.classList.add('drop-upgrade');
      } else {
        catsEl.classList.add('drop-bad');
        if (el) el.classList.add('drop-bad');
      }
      return;
    }

    if (dragKind === 'cat' && catDragId) {
      if (!el || !cid || cid === 'all' || cid === catDragId) { clearCatHints(); return; }   /* 「全部」不作落点 */
      e.preventDefault();
      clearCatHints();
      var r = el.getBoundingClientRect();
      el.classList.add(e.clientY > r.top + r.height / 2 ? 'drop-pos-after' : 'drop-pos-before');
      return;
    }
    if (dragKind === 'link' && dragId) {
      if (!el || !cid || cid === 'all') return;   /* 「全部」不作落点 */
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      clearCatHints();
      el.classList.add('drop-hover');
    }
  });
  catsEl.addEventListener('drop', function(e){
    var C2 = COL();
    var bEl = batchElOf(e);
    var el = e.target.closest ? e.target.closest('.cat') : null;
    var cid = el ? el.getAttribute('data-cat') : null;

    /* ① 落在批次子项上 */
    if (bEl && C2) {
      e.preventDefault();
      e.stopPropagation();
      var bid = bEl.getAttribute('data-batchcat');
      var bkey = bEl.getAttribute('data-batch');
      var why = bEl.getAttribute('data-dnd-why') || '';
      var moved = false;
      if (dragKind === 'link' && dragId) {
        var lid = dragId;
        dragId = null; dragKind = null;
        clearCatHints();
        moved = C2.moveLinkToBatch(lid, bid, bkey);
      } else if (dragKind === 'cat' && catDragId) {
        var sid = catDragId;
        catDragId = null; dragKind = null;
        clearCatHints();
        moved = C2.downgradeCat(sid, bkey);
      } else if (dragKind === 'batch' && C2.dragBatch()) {
        var d = C2.dragBatch();
        C2.dragBatch(null);
        dragKind = null;
        clearCatHints();
        moved = C2.swapBatchOrder(d.catId, d.key, bkey, false);
        if (!moved) toast('该位置无法交换：只能与同一「临时收纳」下的其它批次换位');
      } else if (dragKind === 'cat' && !catDragId) {
        catDragId = null; dragKind = null;
        clearCatHints();
      }
      if (!moved && why) toast(why);
      return;
    }

    /* ② 批次拖到分类区域 → 升级为独立顶级分类（名称沿用批次的时间日期名）。
       落点合法性在 drop 时二次校验：「全部」行不作落点，避免非法拖拽静默升级 */
    if (dragKind === 'batch' && C2 && C2.dragBatch()) {
      e.preventDefault();
      e.stopPropagation();
      var bd = C2.dragBatch();
      var legalDrop = !el || (cid && cid !== 'all');
      C2.dragBatch(null);
      dragKind = null;
      clearCatHints();
      if (!legalDrop) { toast('「全部」不是有效落点：请拖到侧栏空白处或其它分类位置'); return; }
      C2.upgradeBatch(bd.catId, bd.key);
      return;
    }

    if (dragKind === 'cat' && catDragId) {
      e.preventDefault();
      var src = catDragId, after = false;
      catDragId = null; dragKind = null;
      clearCatHints();
      if (!el || !cid || cid === 'all' || cid === src) return;
      var r = el.getBoundingClientRect();
      after = e.clientY > r.top + r.height / 2;
      reorderCats(src, cid, after);
      return;
    }
    if (dragKind === 'link' && dragId) {
      if (!el || !cid || cid === 'all') { clearCatHints(); return; }
      e.preventDefault();
      e.stopPropagation();
      var id = dragId;
      dragId = null; dragKind = null;
      clearCatHints();
      moveLinkToCat(id, cid);
    }
  });
  catsEl.addEventListener('dragend', function(e){
    var be = batchElOf(e);
    if (be) { be.classList.remove('dragging-cat'); be.removeAttribute('data-dnd-why'); }
    var el = e.target.closest ? e.target.closest('.cat') : null;
    if (el) el.classList.remove('dragging-cat');
    var C3 = COL();
    if (C3) C3.dragBatch(null);
    if (dragKind === 'batch') dragKind = null;
    catDragId = null;
    if (dragKind === 'cat') dragKind = null;
    clearCatHints();
    if (dragId) dragId = null;
  });

  /* ② 点击文件夹磁贴 → 打开浮层（文件夹没有 href，必须显式接管） */
  $('#grid').addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('.tile') : null;
    if (!t || t.getAttribute('data-folder') !== '1') return;
    if (e.target.closest('.tile-more')) return;   /* 更多操作按钮交给原菜单逻辑 */
    e.preventDefault(); e.stopPropagation();
    openFolder(t.getAttribute('data-id'));
  });

  /* ③ 文件夹浮层：关闭 / 重命名 / 解散 / 条目拖出还原 */
  var fv = $('#folderView');
  if (!fv) return;
  var fc = $('#folderClose');
  if (fc) fc.addEventListener('click', closeFolder);
  /* ②-1 Ctrl / Command + 单击文件夹内的条目 → 同样在新窗口打开（V1.1.0，与磁贴保持一致） */
  fv.addEventListener('click', function(e){
    if (!isNewWindowClick(e)) return;
    var it = e.target.closest ? e.target.closest('.folder-item') : null;
    if (!it || it.tagName !== 'A' || !it.getAttribute('href')) return;
    e.preventDefault(); e.stopPropagation();
    openLinkInNewWindow(it.getAttribute('href'));
  });
  fv.addEventListener('click', function(e){ if (e.target.id === 'folderView') closeFolder(); });
  var fr = $('#folderRename');
  if (fr) fr.addEventListener('click', function(){ if (folderOpenId) renameFolderForm(folderOpenId); });
  var fd = $('#folderDissolve');
  if (fd) fd.addEventListener('click', function(){
    var id = folderOpenId;
    if (!id) return;
    confirmBox('解散文件夹', '文件夹内的条目会全部还原成页面上的普通磁贴，不会删除任何链接。确定解散吗？', function(){
      dissolveFolder(id);
    });
  });
  fv.addEventListener('dragstart', function(e){
    var it = e.target.closest ? e.target.closest('.folder-item') : null;
    if (!it) return;
    folderDrag = { fid: it.getAttribute('data-fid'), iid: it.getAttribute('data-iid') };
    dragKind = 'folder-item';
    it.classList.add('is-pulling');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', folderDrag.iid); } catch (err) {}
    }
  });
  fv.addEventListener('dragend', function(e){
    var it = e.target.closest ? e.target.closest('.folder-item') : null;
    if (it) it.classList.remove('is-pulling');
    folderDrag = null;
    if (dragKind === 'folder-item') dragKind = null;
  });
  document.addEventListener('dragover', function(e){
    if (!folderDrag) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  });
  document.addEventListener('drop', function(e){
    if (!folderDrag) return;
    e.preventDefault();
    var d = folderDrag, iid = d.iid, fid = d.fid;
    folderDrag = null; dragKind = null;
    if (e.target.closest && e.target.closest('#folderView')) {
      toast('请把条目拖到文件夹浮层外面再松手');
      return;
    }
    detachFolderItem(fid, iid);
  });
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && folderOpenId) closeFolder();
  }, true);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindDragFeatures);
else bindDragFeatures();

