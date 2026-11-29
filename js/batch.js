/* BinixOvO Tab · js/batch.js —— 职责：批量操作（多选模式）：进入 / 退出、勾选与全选 / 反选、批量移动到分类、批量打开、批量删除
 * 依赖：core.js（esc / toast / $ / $$）、tiles.js（visibleLinks / linkOf / isFolder / openMenu / addCatForm / confirmBox / save / render）
 * 暴露：window.Binix.batch ｜ 说明：选中态只是运行时状态，不写入 localStorage，
 *       存储结构（binixovo.tab.v1）与方案导入导出格式均不新增字段，保持完全兼容 */

/* ================= 运行时状态 ================= */
var batchMode = false;   /* 是否处于多选模式 */
var batchSel = [];       /* 已选磁贴 id 数组（随分类切换清空） */

function batchIsActive(){ return batchMode === true; }
function batchCount(){ return batchSel.length; }
function batchVisibleIds(){ return visibleLinks().map(function(l){ return l.id; }); }

/* ================= 选中态同步 ================= */
/* 多选模式下的 DOM 表现全部由 sync() 统一收敛：入口按钮状态、body 标记、磁贴勾选态、操作条数字与可用性。
 * renderGrid() 结尾会调用它，因此重渲染（移动 / 删除 / 切换分类）后选中态不会丢失也不会错位 */
function batchSync(){
  document.body.classList.toggle('batch-mode', batchMode);
  var btn = $('#batchBtn');
  if (btn) {
    btn.classList.toggle('on', batchMode);
    btn.setAttribute('aria-pressed', batchMode ? 'true' : 'false');
    btn.setAttribute('title', batchMode ? '退出批量操作' : '批量操作：多选后统一移动、打开或删除');
  }
  batchSyncTiles();
  batchSyncBar();
}

function batchSyncTiles(){
  $$('#grid .tile').forEach(function(el){
    var id = el.getAttribute('data-id');
    var on = batchMode && batchSel.indexOf(id) >= 0;
    el.classList.toggle('sel', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
    /* 多选模式禁用原生 HTML5 拖拽（排序 / 拖拽合并成文件夹），退出后恢复 */
    el.setAttribute('draggable', batchMode ? 'false' : 'true');
  });
}

function batchSyncBar(){
  var bar = $('#batchBar');
  if (!bar) return;
  bar.classList.toggle('show', batchMode);
  bar.setAttribute('aria-hidden', batchMode ? 'false' : 'true');
  var n = batchSel.length;
  var total = batchVisibleIds().length;
  var cnt = $('#batchCount');
  if (cnt) cnt.textContent = '已选 ' + n + ' 项';
  $$('[data-batch]', bar).forEach(function(b){
    var k = b.getAttribute('data-batch');
    if (k === 'all') b.disabled = (!total || n >= total);
    else if (k === 'invert') b.disabled = !total;
    else if (k === 'cancel') b.disabled = !n;
    else b.disabled = !n;   /* move / open / delete 需要至少选中 1 项 */
  });
}

/* ================= 进入 / 退出 ================= */
function batchEnter(){
  if (batchMode) return;
  batchMode = true;
  batchSel = [];
  closeMenu();
  batchSync();
  toast('批量操作已开启：点击磁贴即可勾选');
}

function batchExit(silent){
  if (!batchMode) return;
  batchMode = false;
  batchSel = [];
  batchSync();
  if (!silent) toast('已退出批量操作');
}

function batchToggleMode(){ if (batchMode) batchExit(); else batchEnter(); }

/* ================= 勾选 ================= */
function batchToggle(id, force){
  if (!id || !linkOf(id)) return;
  var i = batchSel.indexOf(id);
  var want = (typeof force === 'boolean') ? force : (i < 0);
  if (want && i < 0) batchSel.push(id);
  else if (!want && i >= 0) batchSel.splice(i, 1);
  batchSyncTiles();
  batchSyncBar();
}

function batchSelectAll(){
  batchSel = batchVisibleIds();
  batchSyncTiles();
  batchSyncBar();
}

function batchInvert(){
  var vis = batchVisibleIds();
  batchSel = vis.filter(function(id){ return batchSel.indexOf(id) < 0; });
  batchSyncTiles();
  batchSyncBar();
}

function batchClear(){
  batchSel = [];
  batchSyncTiles();
  batchSyncBar();
}

/* ================= 批量移动到分类 ================= */
function batchMove(){
  var ids = batchSel.slice();
  if (!ids.length) return;
  var items = state.cats.map(function(c){
    var hit = ids.filter(function(id){ var l = linkOf(id); return l && l.cat === c.id; }).length;
    return { label: c.name, key: 'c:' + c.id, active: hit === ids.length };
  });
  items.push({ label: '新建分类…', key: '__new' });
  openMenu(items, { el: $('#batchMove') });
  ctxHandler = function(key){
    function apply(cat){
      ids.forEach(function(id){ var l = linkOf(id); if (l) l.cat = cat.id; });
      save();
      batchSel = [];            /* 移动后选择清空，避免误操作到已不在当前页的条目 */
      render();
      toast('已移动 ' + ids.length + ' 项到「' + cat.name + '」');
    }
    if (key === '__new') { addCatForm(apply); return; }
    if (key.indexOf('c:') !== 0) return;
    var cid = key.slice(2);
    var cat = state.cats.filter(function(c){ return c.id === cid; })[0];
    if (!cat) return;
    apply(cat);
  };
}

/* ================= 批量打开（新标签逐个打开） ================= */
function batchOpen(){
  var urls = [];
  batchSel.forEach(function(id){
    var l = linkOf(id);
    if (!l) return;
    if (isFolder(l)) {
      l.items.forEach(function(it){ if (it && it.url) urls.push(it.url); });
    } else if (l.url) {
      urls.push(l.url);
    }
  });
  if (!urls.length) { toast('选中的磁贴里没有可打开的链接'); return; }
  var opened = 0, blocked = 0;
  urls.forEach(function(u){
    var w = null;
    try { w = window.open(u, '_blank'); } catch (err) { w = null; }
    if (w && !w.closed) opened++; else blocked++;
  });
  if (blocked) toast('已打开 ' + opened + ' 个链接，' + blocked + ' 个被浏览器拦截；请允许本站弹出窗口后重试');
  else toast('已在新标签打开 ' + opened + ' 个链接');
}

/* ================= 批量删除（必须二次确认） ================= */
function batchDelete(){
  var ids = batchSel.slice();
  if (!ids.length) return;
  var names = [], folders = 0;
  ids.forEach(function(id){
    var l = linkOf(id);
    if (!l) return;
    names.push(l.title || l.url || '未命名');
    if (isFolder(l)) folders++;
  });
  var n = names.length;
  if (!n) return;
  var preview = names.slice(0, 4).join('、') + (n > 4 ? ' 等' : '');
  var note = folders ? '（其中 ' + folders + ' 个是文件夹磁贴，其内部条目一并移除）' : '';
  confirmBox('批量删除',
    '即将删除选中的 ' + n + ' 个磁贴：' + preview + note + '。确认后立即从当前分类与本地存储中移除，删除后可通过提示条「撤销」恢复。',
    function(){
      var removed = [];
      ids.forEach(function(id){
        var i = state.links.findIndex(function(x){ return x.id === id; });
        if (i >= 0) removed.push({ i: i, l: state.links[i] });
      });
      if (!removed.length) return;
      removed.sort(function(a, b){ return b.i - a.i; })
        .forEach(function(r){ state.links.splice(r.i, 1); });
      save();
      batchSel = [];
      render();
      toast('已删除 ' + removed.length + ' 个磁贴', '撤销', function(){
        removed.sort(function(a, b){ return a.i - b.i; })
          .forEach(function(r){ state.links.splice(r.i, 0, r.l); });
        save();
        render();
      });
    }, '删除');
}

/* ================= 操作条分发 ================= */
function batchHandle(k){
  if (k === 'all') batchSelectAll();
  else if (k === 'invert') batchInvert();
  else if (k === 'move') batchMove();
  else if (k === 'open') batchOpen();
  else if (k === 'delete') batchDelete();
  else if (k === 'cancel') batchClear();
  else if (k === 'exit') batchExit();
}

/* ================= 绑定（由 app.js 的 bind() 调用一次） ================= */
function bindBatch(){
  var btn = $('#batchBtn');
  if (btn) btn.addEventListener('click', function(){ batchToggleMode(); });

  var bar = $('#batchBar');
  if (bar) bar.addEventListener('click', function(e){
    var b = e.target.closest ? e.target.closest('[data-batch]') : null;
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    batchHandle(b.getAttribute('data-batch'));
  });

  /* Esc 退出多选；弹窗或右键菜单展开时让位给它们自己的 Esc 逻辑 */
  document.addEventListener('keydown', function(e){
    if (e.key !== 'Escape' || !batchMode) return;
    var modal = $('#modal');
    if (modal && modal.classList.contains('show')) return;
    var ctx = $('#ctx');
    if (ctx && ctx.classList.contains('show')) return;
    batchExit();
  }, true);
}

/* ================= 导出 ================= */
window.Binix = window.Binix || {};
window.Binix.batch = {
  isActive: batchIsActive,
  count: batchCount,
  enter: batchEnter,
  exit: batchExit,
  toggle: batchToggleMode,
  toggleId: batchToggle,
  all: batchSelectAll,
  invert: batchInvert,
  clear: batchClear,
  move: batchMove,
  open: batchOpen,
  del: batchDelete,
  sync: batchSync,
  bind: bindBatch
};
