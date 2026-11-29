/* BinixOvO Tab · js/collect.js —— V1.2.0 左侧栏收纳管理
/* BinixOvO Tab · js/collect.js —— V1.2.0 左侧栏收纳管理（V1.2.1 调整菜单与还原语义）
 *       ③分类与批次的完整上下文菜单（还原 ×3 / 共享 / 复制 / 重命名备注 / 锁定 / 星标 /
 *         待处理 / 归档 / 置顶 / 导入 / 排序 / 去重 / 移动 / 回收站 / 标签页分组）
 *       ④状态标记持久化（state.meta，按目标 tid 存布尔位与备注，不动 cats/links 原有字段）
 *       ⑤回收站（state.trash 快照，可恢复）⑥批次拖拽升降级的数据操作
 * 依赖：core.js（$, $$, esc, uid, toast）、storage.js（state, save）、
 *      tiles.js（renderCats, renderGrid, renderGridSwap, openMenu, closeMenu, openForm,
 *               confirmBox, closeModal, batchesOfCat, batchCat, batchLabel, batchIdOf,
 *               batchShortName, batchTsOf, catNameOf, catOpen, setActiveBatch,
 *               activeBatchKey, normUrl, hostOf, isFolder, linkOf）
 * 暴露：window.Binix.collect
 *
 * 数据模型（全部为「可选字段」，缺失即旧数据，normalizeBatchCats 与 load() 原样透传，不会丢条目）：
 *   state.meta  = { '<tid>': { star, lock, todo, archived, pin, name, note } }
 *                 tid = 'c:<catId>'（分类）| 'b:<catId>:<batchKey>'（批次）
 *   state.trash = [ { tid, kind, name, catId, catName, batchKey, at, links:[...] } ]
 *   state.cats[i].kind   = 'folder' | 'group'（图标与层级语义；V1.2.1 起菜单不再提供新建入口）
 *   state.cats[i].parent = '<catId>'（分组子项，列表仍扁平存放，只在渲染时缩进）
 *   state.links[i].b     = 't<毫秒时间戳>'（V1.0.9 已有字段，本版用于批次归属与升降级）
 *
 * V1.2.9 新增：分类 / 收纳批次的「导出分类」「导出批次」（右键菜单，导出可下载 JSON：格式标识 +
 *   版本 + 分类名称 + 备注等元信息 + 全部链接，含文件夹型条目的内部条目）与「导入分类」
 *   （分类标题行按钮 + 隐藏 file input；校验后新建分类并写入链接，重名另存不覆盖，全程 toast 反馈）。
 *   导入的链接统一重新分配 id，仅写 id/title/url/cat（文件夹另带 folder/items），不新增存储键。
 */
(function(){
  'use strict';
  var B = window.Binix = window.Binix || {};
  var batchDrag = null;                      /* 正在拖拽的批次：{ catId, key } */

  /* ================= 小工具 ================= */
  function has(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function clone(o){ try { return JSON.parse(JSON.stringify(o)); } catch (e) { return null; } }
  function p2(n){ return (n < 10 ? '0' : '') + n; }
  function fmtTime(ms){
    var d = new Date(ms);
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }
  function tsOfKey(key){
    var m = /^t(\d{10,16})$/.exec(String(key || ''));
    return m ? parseInt(m[1], 10) : 0;
  }

  /* ================= 状态标记（state.meta） ================= */
  function metaStore(){
    if (!state.meta || typeof state.meta !== 'object' || Array.isArray(state.meta)) state.meta = {};
    return state.meta;
  }
  function metaOf(tid){
    var m = metaStore()[tid];
    return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {};
  }
  function metaSet(tid, patch){
    var store = metaStore(), cur = metaOf(tid), next = {}, k;
    for (k in cur) if (has(cur, k)) next[k] = cur[k];
    for (k in patch) if (has(patch, k)) next[k] = patch[k];
    ['star', 'lock', 'todo', 'archived', 'pin'].forEach(function(f){ if (!next[f]) delete next[f]; });
    if (!next.name) delete next.name;
    if (!next.note) delete next.note;
    if (Object.keys(next).length) store[tid] = next; else delete store[tid];
    save();
    return next;
  }
  function metaToggle(tid, field){
    var next = !metaOf(tid)[field];
    var patch = {};
    patch[field] = next;
    metaSet(tid, patch);
    return next;
  }
  function isLocked(tid){ return !!metaOf(tid).lock; }
  function tidCat(catId){ return 'c:' + catId; }
  function tidBatch(catId, key){ return 'b:' + catId + ':' + key; }
  function badgeHTML(tid){
    var m = metaOf(tid), out = [];
    if (m.pin) out.push("<span class='b-pin' title='已固定到顶部'><svg class='ic'><use href='#i-pin'></use></svg></span>");
    if (m.star) out.push("<span class='b-star' title='已加星标'><svg class='ic'><use href='#i-star'></use></svg></span>");
    if (m.lock) out.push("<span class='b-lock' title='已锁定'><svg class='ic'><use href='#i-lock'></use></svg></span>");
    if (m.todo) out.push("<span class='b-todo' title='待处理任务'><svg class='ic'><use href='#i-todo'></use></svg></span>");
    if (m.archived) out.push("<span class='b-arch' title='已归档'><svg class='ic'><use href='#i-archive'></use></svg></span>");
    if (m.note) out.push("<span class='b-note' title='" + esc(m.note) + "'><span class='b-dot'></span></span>");
    return out.length ? "<span class='coll-badge'>" + out.join('') + '</span>' : '';
  }
  function catIcon(c){
    return (c && c.kind === 'group') ? 'i-group' : 'i-folder';
  }
  /* 置顶只影响渲染顺序（稳定排序，其余顺序不变），不改 state.cats 的物理位置 */
  function sortCats(cats){
    var pins = [], rest = [];
    (cats || []).forEach(function(c){
      if (!c) return;
      (metaOf(tidCat(c.id)).pin ? pins : rest).push(c);
    });
    return pins.concat(rest);
  }
  function batchNameOf(catId, b){
    var m = metaOf(tidBatch(catId, b.key));
    if (m.name) return m.name + ' · ' + b.n + ' 项';
    return b.label || (batchShortName(b.key) + ' · ' + b.n + ' 项');
  }
  /* 收纳栏右侧：临时收纳分类 id 与其中的链接（V1.3.3 起不再按时间范围筛选） */
  function batchCatId(){
    var c = batchCat();
    return c ? c.id : '';
  }
  function collectLinks(){
    var cid = batchCatId();
    if (!cid) return [];
    return state.links.filter(function(l){ return l && l.cat === cid; });
  }

  /* ================= 目标描述（分类 / 批次共用一套菜单） ================= */
  function linksOf(t){
    if (!t) return [];
    if (t.kind === 'cat') return state.links.filter(function(l){ return l && l.cat === t.catId; });
    return state.links.filter(function(l){ return l && l.cat === t.catId && batchIdOf(l) === t.key; });
  }
  function makeTarget(kind, catId, key){
    var isBatch = kind === 'batch';
    var c = null;
    for (var i = 0; i < state.cats.length; i++) { if (state.cats[i] && state.cats[i].id === catId) { c = state.cats[i]; break; } }
    var tid = isBatch ? tidBatch(catId, key) : tidCat(catId);
    var name = isBatch ? batchShortName(key) : (c ? String(c.name || '未命名') : '未命名');
    var t = { kind: kind, catId: catId, key: key || '', tid: tid, name: name, count: 0 };
    t.count = linksOf(t).length;
    return t;
  }

  /* ================= 菜单渲染（带图标与 ? 提示的完整版） ================= */
  var MENU_ICON = {
    'rst-newwin': 'i-window', 'rst-here': 'i-window-cur', 'rst-inco': 'i-inco',
    'share': 'i-share', 'copy': 'i-clip', 'export': 'i-download',
    'lock': 'i-lock', 'star': 'i-star', 'todo': 'i-todo', 'archive': 'i-archive', 'pin': 'i-pin',
    'import': 'i-import',
    'sort': 'i-sort', 'dedupe': 'i-dedupe', 'move': 'i-move',
    'trash': 'i-trash', 'tabs': 'i-tabs'
  };
  function buildMenu(t){
    var m = metaOf(t.tid);
    var isBatch = t.kind === 'batch';
    var batchCatOnly = !isBatch && t.catId === batchCatId();
    var items = [
      { label: '在新窗口中还原', key: 'rst-newwin', tip: '新建一个窗口，把这一组链接全部打开' + (t.count ? '（' + t.count + ' 项，收纳条目保留）' : '') },
      { label: '在此窗口中还原', key: 'rst-here', tip: '在当前窗口用新标签页打开这一组链接' + (t.count ? '（' + t.count + ' 项，收纳条目保留）' : '') },
      { label: '在新的无痕式窗口中还原', key: 'rst-inco', tip: '在无痕窗口打开；未授予无痕权限时自动回落普通窗口' + (t.count ? '（' + t.count + ' 项，收纳条目保留）' : '') },
      { sep: true },
      { label: '共享为网页', key: 'share', tip: '把这一组链接生成为单文件网页并复制到剪贴板' },
      { label: '复制到剪贴板', key: 'copy', tip: '按「标题\\t链接」逐行复制，可直接粘进表格' },
      /* V1.2.9：导出为 JSON（含名称 / 备注 / 标记与全部链接，文件夹型条目连内部条目一起导出），
       * 与「导入分类」配套，可跨设备 / 跨浏览器原样还原 */
      { label: isBatch ? '导出批次' : '导出分类', key: 'export', disabled: !t.count,
        tip: '把' + (isBatch ? '这个批次' : '这个分类') + '导出为 JSON 文件（含备注与文件夹内部条目），可用左侧栏「导入分类」还原' },
      { sep: true },
      { label: '重命名 / 备注', key: 'rename', tip: '自定义显示名称并留下备注，刷新后保持' },
      { sep: true },
      { label: '锁定', key: 'lock', active: !!m.lock, tip: '锁定后该组不允许拖拽升降级与移入回收站' },
      { label: '加星标', key: 'star', active: !!m.star, tip: '星标标记，左侧栏显示星形' },
      { label: '标记为待处理任务', key: 'todo', active: !!m.todo, tip: '作为待处理任务留存，左侧栏显示循环箭头' },
      { label: '标记为已归档', key: 'archive', active: !!m.archived, tip: '归档后仍在列表可见，但名称降权显示' },
      { label: '固定到文件夹顶部', key: 'pin', active: !!m.pin, tip: '置顶到分类列表最前面（不改物理顺序）' },
      { sep: true },
      { label: '在此导入链接', key: 'import', tip: '把一条新链接直接收进' + (isBatch ? '这个批次' : '这个分类') },
      { sep: true },
      { label: '排序', key: 'sort', tip: '按收纳时间或名称重排这一组磁贴' },
      { label: '移除重复项', key: 'dedupe', tip: '同组内链接地址重复时只保留第一条' },
      { label: '移动', key: 'move', tip: '把这一组链接整体移到其它分类' },
      { sep: true },
      { label: '移至回收站', key: 'trash', danger: true, tip: 'danger', disabled: batchCatOnly || isLocked(t.tid) },
      { sep: true },
      { label: '以浏览器标签页分组方式打开', key: 'tabs', tip: '打开为同一标签组，且保留收纳条目（可反复打开）' }
    ];
    /* 统一补图标：MENU_ICON 未覆盖的项（重命名/排序/移动等）保持纯文字，与截图一致 */
    items.forEach(function(it){ if (!it.sep && it.key && MENU_ICON[it.key]) it.ic = MENU_ICON[it.key]; });
    return items;
  }
  function openCtx(items, pos, handler){
    ctxHandler = function(key){ handler(key); };
    closeMenu();
    openMenu(items, pos);
  }
  function menuPos(pos){ return pos || { x: 24, y: 120 }; }

  function openFor(t, pos){
    openCtx(buildMenu(t), menuPos(pos), function(key){ onAction(t, key); });
  }
  function catMenu(catId, pos){
    if (!catId || catId === 'all') { toast('「全部」不支持分类操作'); return; }
    openFor(makeTarget('cat', catId, ''), pos);
  }
  function batchMenu(catId, key, pos){
    if (!catId || !key) return;
    openFor(makeTarget('batch', catId, key), pos);
  }

  /* ================= 动作分发 ================= */
  function onAction(t, key){
    if (key === 'rst-newwin') return doRestore(t, 'newwin');
    if (key === 'rst-here') return doRestore(t, 'here');
    if (key === 'rst-inco') return doRestore(t, 'incognito');
    if (key === 'share') return shareAsPage(t);
    if (key === 'copy') return copyList(t);
    if (key === 'export') return exportTarget(t);
    if (key === 'rename') return renameTarget(t);
    if (key === 'lock') return toggleFlag(t, 'lock', '锁定');
    if (key === 'star') return toggleFlag(t, 'star', '星标');
    if (key === 'todo') return toggleFlag(t, 'todo', '待处理任务');
    if (key === 'archive') return toggleFlag(t, 'archived', '归档');
    if (key === 'pin') return toggleFlag(t, 'pin', '置顶');
    if (key === 'import') return importLink(t);
    if (key === 'sort') return sortTarget(t);
    if (key === 'dedupe') return dedupeTarget(t);
    if (key === 'move') return moveTarget(t);
    if (key === 'trash') return toTrash(t);
    if (key === 'tabs') return doRestore(t, 'tabs');
  }
  function toggleFlag(t, field, label){
    if (field !== 'star' && isLocked(t.tid) && field !== 'lock') {
      /* 锁定只限制「破坏性/结构变更」：状态标记仍可改，此处放行，不做拦截 */
    }
    var on = metaToggle(t.tid, field);
    renderCats();
    toast((on ? '已' : '已取消') + label + '：' + t.name);
  }

  /* ================= 还原 ================= */
  function playable(u){
    u = String(u || '').trim();
    return /^(https?|file|ftp):\/\//i.test(u);
  }
  function linksToUrls(list){
    var urls = [];
    list.forEach(function(l){
      if (!l) return;
      if (isFolder(l)) {
        (l.items || []).forEach(function(it){ if (it && playable(it.url)) urls.push(String(it.url).trim()); });
      } else if (playable(l.url)) urls.push(String(l.url).trim());
    });
    return urls;
  }
  function removeLinks(ids, dropCatId){
    if (!ids || !ids.length) return 0;
    var set = Object.create(null);
    ids.forEach(function(id){ set[id] = 1; });
    var before = state.links.length;
    state.links = state.links.filter(function(l){ return !(l && set[l.id]); });
    if (dropCatId) {
      state.cats = state.cats.filter(function(c){ return c && c.id !== dropCatId; });
      if (metaStore()[tidCat(dropCatId)]) delete metaStore()[tidCat(dropCatId)];
      if (typeof activeCat !== 'undefined' && activeCat === dropCatId) activeCat = 'all';
    }
    save();
    return before - state.links.length;
  }
  function openFail(){ toast('打开失败：浏览器拒绝创建标签页，请检查扩展权限后重试'); }
  function softFail(){ if (window.chrome && chrome.runtime && chrome.runtime.lastError) toast('部分链接打开失败：' + chrome.runtime.lastError.message); }
  function focusWin(id){ try { if (chrome.windows && chrome.windows.update && typeof id === 'number') chrome.windows.update(id, { focused: true }); } catch (e) {} }
  function focusCurrentWin(){ try { if (chrome.windows && chrome.windows.getCurrent && chrome.windows.update) chrome.windows.getCurrent(function(w){ if (w && w.id != null) chrome.windows.update(w.id, { focused: true }); }); } catch (e) {} }
  function openInCurrent(urls){
    urls.forEach(function(u){ chrome.tabs.create({ url: u, active: false }, softFail); });
    focusCurrentWin();
  }
  function openUrls(urls, mode){
    var hasTabs = !!(window.chrome && chrome.tabs && typeof chrome.tabs.create === 'function');
    if (!hasTabs) {
      var ok = 0;
      urls.forEach(function(u){ try { if (window.open(u, '_blank', 'noopener')) ok++; } catch (e) {} });
      if (!ok) openFail();
      return;
    }
    if (mode === 'tabs') { openAsGroup(urls); return; }
    if (mode === 'newwin' && chrome.windows && chrome.windows.create) {
      chrome.windows.create({ url: urls[0], focused: true }, function(win){
        if (chrome.runtime && chrome.runtime.lastError) {
          toast('新窗口打开失败：' + chrome.runtime.lastError.message + '，已改为在当前窗口打开');
          openInCurrent(urls); return;
        }
        if (!win) { openInCurrent(urls); return; }
        focusWin(win.id);
        urls.slice(1).forEach(function(u){ chrome.tabs.create({ windowId: win.id, url: u, active: false }, softFail); });
      });
      return;
    }
    if (mode === 'incognito' && chrome.windows && chrome.windows.create) {
      chrome.windows.create({ url: urls[0], incognito: true, focused: true }, function(win){
        if (chrome.runtime && chrome.runtime.lastError) { incognitoFallback(urls); return; }
        if (!win) { incognitoFallback(urls); return; }
        focusWin(win.id);
        urls.slice(1).forEach(function(u){ chrome.tabs.create({ windowId: win.id, url: u, active: false }, softFail); });
      });
      return;
    }
    openInCurrent(urls);
  }
  function incognitoFallback(urls){
    toast('未获得无痕窗口权限，已改为在当前窗口打开');
    openInCurrent(urls);
  }

  function openAsGroup(urls){
    if (!chrome.tabs || typeof chrome.tabs.group !== 'function') {
      toast('当前浏览器不支持标签页分组，已按普通标签页打开');
      urls.forEach(function(u){ chrome.tabs.create({ url: u, active: false }); });
      return;
    }
    var left = urls.length, ids = [];
    urls.forEach(function(u){
      chrome.tabs.create({ url: u, active: false }, function(tab){
        if (tab && tab.id != null) ids.push(tab.id);
        if (--left > 0) return;
        if (!ids.length) return;
        try {
          chrome.tabs.group({ tabIds: ids }, function(gid){
            if (chrome.runtime && chrome.runtime.lastError) {
              toast('标签页已打开，但分组失败：' + chrome.runtime.lastError.message);
              return;
            }
            toast('已按标签页分组方式打开 ' + ids.length + ' 个链接（收纳条目已保留）');
          });
        } catch (e) { toast('标签页已打开，但分组不可用'); }
      });
    });
  }
  function doRestore(t, mode){
    if (isLocked(t.tid)) { toast('「' + t.name + '」已锁定，请先在菜单中解锁'); return; }
    var urls = linksToUrls(linksOf(t));
    if (!urls.length) { toast('「' + t.name + '」里没有可还原的链接'); return; }
    /* V1.2.1 起：在新窗口 / 在此窗口 / 在新的无痕式窗口 三种还原都只负责打开链接，
       不再删除、清空或移动本地磁贴条目；批次条目数量、归属、排序与星标/锁定/归档状态全部保留 */
    openUrls(urls, mode);
    toast('已打开 ' + urls.length + ' 个链接：' + t.name + '（收纳条目已保留）');
  }

  /* ================= 共享 / 复制 ================= */
  function listOfRows(list){
    var rows = [];
    list.forEach(function(l){
      if (!l) return;
      if (isFolder(l)) (l.items || []).forEach(function(it){ if (it) rows.push({ title: it.title || it.url || '', url: it.url || '' }); });
      else rows.push({ title: l.title || l.url || '', url: l.url || '' });
    });
    return rows;
  }
  function b64(str){
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function shareHTML(t, rows){
    var style = 'body{margin:0;padding:32px 26px;font:14px/1.7 -apple-system,Segoe UI,Microsoft YaHei,sans-serif;background:#f6f7fb;color:#1d2129}'
      + 'h1{margin:0 0 4px;font-size:19px}'
      + '.meta{margin:0 0 18px;color:#86909c;font-size:12px}'
      + 'ul{list-style:none;margin:0;padding:0}'
      + 'li{margin:0 0 8px;background:#fff;border:1px solid #e5e6eb;border-radius:10px;padding:11px 13px}'
      + 'a{color:#2f6bff;text-decoration:none;font-weight:600}'
      + 'a:hover{text-decoration:underline}'
      + '.u{display:block;margin-top:3px;color:#86909c;font-size:12px;word-break:break-all}';
    var body = rows.map(function(r){
      return '<li><a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.title || r.url) + '</a><span class="u">' + esc(r.url) + '</span></li>';
    }).join('');
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
      + '<meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<title>' + esc(t.name + ' · 收纳分享') + '</title><style>' + style + '</style></head><body>'
      + '<h1>' + esc(t.name + ' · 收纳分享') + '</h1>'
      + '<p class="meta">共 ' + rows.length + ' 个链接 · 导出于 ' + esc(fmtTime(Date.now())) + ' · BinixOvO Tab</p>'
      + '<ul>' + body + '</ul></body></html>';
  }
  function fallbackCopy(txt, cb){
    var ta = document.createElement('textarea');
    ta.value = txt;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    if (cb) cb(ok);
  }
  function copyText(txt, cb){
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function(){ if (cb) cb(true); }, function(){ fallbackCopy(txt, cb); });
      return;
    }
    fallbackCopy(txt, cb);
  }
  function shareAsPage(t){
    var rows = listOfRows(linksOf(t));
    if (!rows.length) { toast('「' + t.name + '」里没有可分享的链接'); return; }
    if (rows.length > 200) { toast('单组链接过多（' + rows.length + ' 条），请先拆分再共享'); return; }
    var html = shareHTML(t, rows);
    copyText('data:text/html;charset=utf-8;base64,' + b64(html), function(ok){
      if (ok) toast('分享网页已生成并复制，共 ' + rows.length + ' 个链接，粘贴到地址栏即可打开');
      else toast('复制失败，请改用「复制到剪贴板」');
    });
  }
  function copyList(t){
    var rows = listOfRows(linksOf(t));
    if (!rows.length) { toast('「' + t.name + '」里没有可复制的链接'); return; }
    var txt = rows.map(function(r){ return r.title + '\t' + r.url; }).join('\r\n');
    copyText(txt, function(ok){ toast(ok ? '已复制 ' + rows.length + ' 条链接到剪贴板' : '复制失败，请检查剪贴板权限'); });
  }

  /* ================= 重命名 / 备注 ================= */
  function renameTarget(t){
    var m = metaOf(t.tid);
    openForm({
      title: '重命名 / 备注 · ' + t.name,
      head: "<p class='field-tip'>名称只影响显示，不改变分类数据；备注会作为悬停提示显示。</p>",
      fields: [
        { key: 'name', label: '名称（留空则恢复默认）', value: m.name || '', placeholder: t.name },
        { key: 'note', label: '备注（最多 120 字）', value: m.note || '', placeholder: '例如：周一例会待读' }
      ],
      onSubmit: function(d){
        metaSet(t.tid, { name: String(d.name || '').trim().slice(0, 24), note: String(d.note || '').trim().slice(0, 120) });
        renderCats();
        toast('已保存名称与备注');
        return true;
      }
    });
  }

  /* ================= 导入链接 ================= */
  function importLink(t){
    if (isLocked(t.tid)) { toast('「' + t.name + '」已锁定，请先解锁'); return; }
    openForm({
      title: '在此导入链接 · ' + t.name,
      fields: [
        { key: 'url', label: '链接地址', placeholder: 'https://example.com/page' },
        { key: 'title', label: '名称（可留空，自动取域名）', placeholder: '示例站点' }
      ],
      onSubmit: function(d){
        var u = '';
        try { u = normUrl(d.url); } catch (e) { u = String(d.url || '').trim(); }
        if (!u || !playable(u)) { toast('请输入合法链接（http/https/file/ftp）'); return false; }
        var title = String(d.title || '').trim();
        if (!title) { try { title = hostOf(u) || u; } catch (e) { title = u; } }
        var link = { id: uid(), title: title.slice(0, 80), url: u, cat: t.catId };
        if (t.kind === 'batch') link.b = t.key;
        state.links.push(link);
        save(); renderCats(); renderGrid(); updateBar();
        toast('已导入：' + link.title);
        return true;
      }
    });
  }

  /* ================= 导出分类 / 批次为 JSON（V1.2.9） =================
   * 设计要点：
   *   ① 只导出「渲染所需」的白名单字段，不导出 id 与运行时字段（x/y/width 等），
   *      导入时统一重新分配 id，避免与现有条目冲突；
   *   ② 元信息写成扁平可读字段（catName / note / displayName / flags），
   *      同时保留 format / formatVersion 做格式强校验，便于跨版本演进；
   *   ③ 文件夹型条目（folder:true）连内部 items 一并导出，导入时逐条重建，
   *      保证「导出 → 导入」后磁贴结构一致。
   */
  var EXPORT_FORMAT = 'binixovo.collect.cat';
  var EXPORT_VERSION = 1;

  function catById(id){
    var i = catIndex(id);
    return i < 0 ? null : state.cats[i];
  }
  /* 文件名安全化：去掉 Windows / 类 Unix 非法字符，压缩空白，限长 */
  function fileSafe(s){
    var out = String(s == null ? '' : s).replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_').replace(/^_+|_+$/g, '');
    return (out || '未命名').slice(0, 36);
  }
  function stampNow(){
    var d = new Date();
    return '' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes());
  }
  function exportLink(l){
    if (l && l.folder === true && Array.isArray(l.items)) {
      return {
        title: String(l.title == null ? '' : l.title),
        url: '',
        folder: true,
        items: l.items.map(function(it){
          return { title: String(it && it.title != null ? it.title : ''), url: String(it && it.url != null ? it.url : '') };
        })
      };
    }
    return { title: String(l && l.title != null ? l.title : ''), url: String(l && l.url != null ? l.url : '') };
  }
  function exportPayload(t){
    var m = metaOf(t.tid);
    var c = catById(t.catId);
    var list = linksOf(t);
    var isBatch = t.kind === 'batch';
    var extId = '';
    try { extId = (window.chrome && chrome.runtime && chrome.runtime.id) ? String(chrome.runtime.id) : ''; } catch (e) { extId = ''; }
    return {
      app: 'BinixOvO Tab',
      format: EXPORT_FORMAT,
      formatVersion: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      exportedFrom: extId,
      kind: isBatch ? 'batch' : 'cat',
      name: String(t.name || ''),
      catName: c ? String(c.name || '') : String(t.name || ''),
      catKind: (c && c.kind === 'group') ? 'group' : 'folder',
      note: String(m.note || ''),
      displayName: String(m.name || ''),
      flags: { star: !!m.star, lock: !!m.lock, todo: !!m.todo, archived: !!m.archived, pin: !!m.pin },
      batchKey: isBatch ? String(t.key || '') : '',
      count: list.length,
      links: list.map(exportLink)
    };
  }
  function downloadJSON(fname, data){
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fname;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function(){
      try { URL.revokeObjectURL(url); } catch (e) {}
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1200);
  }
  function exportTarget(t){
    if (!t) return null;
    var list = linksOf(t);
    if (!list.length) { toast('「' + t.name + '」里没有链接，暂无可导出内容'); return null; }
    var data;
    try { data = exportPayload(t); } catch (e) { toast('导出失败：无法读取该' + (t.kind === 'batch' ? '批次' : '分类') + '的数据'); return null; }
    var fname = 'BinixOvO_' + (data.kind === 'batch' ? '批次' : '分类') + '_' + fileSafe(data.name) + '_' + stampNow() + '.json';
    try { downloadJSON(fname, data); } catch (e) { toast('导出失败：浏览器拒绝了文件下载'); return null; }
    toast('已导出' + (data.kind === 'batch' ? '批次' : '分类') + '「' + data.name + '」：' + data.count + ' 项（JSON 已下载）');
    return data;
  }

  /* ================= 导入分类（V1.2.9） ================= */
  /* 重名保护：同名分类追加「 (2)」「 (3)」…，绝不覆盖既有分类与其链接 */
  function uniqueCatName(base){
    var name = String(base || '').trim().slice(0, 24) || '导入分类';
    var used = Object.create(null);
    state.cats.forEach(function(c){ if (c && c.name != null) used[String(c.name)] = 1; });
    if (!used[name]) return name;
    for (var i = 2; i <= 60; i++) {
      var suffix = ' (' + i + ')';
      var cand = name.slice(0, Math.max(1, 24 - suffix.length)) + suffix;
      if (!used[cand]) return cand;
    }
    return name.slice(0, 20) + ' ' + String(Date.now()).slice(-4);
  }
  function cleanItems(list){
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function(it){
      if (!it || typeof it !== 'object') return;
      var u = '';
      try { u = normUrl(it.url); } catch (e) { u = String(it.url == null ? '' : it.url).trim(); }
      if (!u || !playable(u)) return;
      var title = String(it.title == null ? '' : it.title).trim();
      if (!title) { try { title = hostOf(u) || u; } catch (e) { title = u; } }
      out.push({ id: uid(), title: title.slice(0, 80), url: u });
    });
    return out;
  }
  /* 逐条重建磁贴：普通链接 → {id,title,url,cat}；文件夹 → {id,title,cat,folder:true,items}
   * 与 tiles.js 的 isFolder() 判定一致；无法识别的条目跳过（不写入脏数据） */
  function cleanLinks(list, catId){
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function(it){
      if (!it || typeof it !== 'object') return;
      if (it.folder === true && Array.isArray(it.items)) {
        var sub = cleanItems(it.items);
        if (!sub.length) return;
        var ft = String(it.title == null ? '' : it.title).trim() || '文件夹';
        out.push({ id: uid(), title: ft.slice(0, 80), cat: catId, folder: true, items: sub });
        return;
      }
      var one = cleanItems([it]);
      if (!one.length) return;
      out.push({ id: one[0].id, title: one[0].title, url: one[0].url, cat: catId });
    });
    return out;
  }
  function checkPayload(text){
    var d = null;
    try { d = JSON.parse(String(text || '')); } catch (e) { return { ok: false, err: 'JSON 解析失败：不是有效的 JSON 文件' }; }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, err: '文件内容不是分类导出对象' };
    if (d.format !== EXPORT_FORMAT) return { ok: false, err: '缺少格式标识：请选择本扩展「导出分类」生成的文件' };
    var v = Number(d.formatVersion || 0);
    if (!v) return { ok: false, err: '文件缺少版本号，无法确认兼容性' };
    if (v > EXPORT_VERSION) return { ok: false, err: '文件版本 ' + v + ' 高于当前扩展支持的 ' + EXPORT_VERSION };
    if (!Array.isArray(d.links)) return { ok: false, err: '文件里没有 links 数组' };
    return { ok: true, data: d };
  }
  function importCat(text){
    var r = checkPayload(text);
    if (!r.ok) { toast(r.err); return null; }
    var d = r.data;
    var baseName = String(d.catName || d.name || '导入分类').trim().slice(0, 24) || '导入分类';
    var name = uniqueCatName(baseName);
    var cat = { id: uid(), name: name };
    if (d.catKind === 'group') cat.kind = 'group';
    state.cats.push(cat);
    var links = cleanLinks(d.links, cat.id);
    links.forEach(function(l){ state.links.push(l); });
    /* 元信息（自定义名称 / 备注 / 标记位）一并还原到新分类的 tid，保证导出→导入语义一致 */
    var patch = {};
    if (d.note) patch.note = String(d.note).slice(0, 120);
    if (d.displayName) patch.name = String(d.displayName).slice(0, 24);
    if (d.flags && typeof d.flags === 'object') {
      ['star', 'lock', 'todo', 'archived', 'pin'].forEach(function(f){ if (d.flags[f]) patch[f] = true; });
    }
    if (Object.keys(patch).length) metaSet(tidCat(cat.id), patch);
    save();
    renderCats();
    renderGrid();
    updateBar();
    var renamed = name !== baseName;
    toast('已导入分类「' + name + '」：' + links.length + ' 项' + (renamed ? '（原名「' + baseName + '」已存在，已另存为新分类）' : ''));
    return { cat: cat, links: links, renamed: renamed, skipped: d.links.length - links.length };
  }
  /* 「导入分类」入口绑定：#catImport 按钮 → 隐藏的 #fileCatJson → 解析 → importCat() */
  function bindImport(){
    var btn = document.getElementById('catImport');
    var file = document.getElementById('fileCatJson');
    if (btn && file && !btn.getAttribute('data-cat-import')) {
      btn.setAttribute('data-cat-import', '1');
      btn.addEventListener('click', function(ev){
        if (ev && ev.stopPropagation) ev.stopPropagation();
        file.value = '';
        file.click();
      });
    }
    if (file && !file.getAttribute('data-cat-import')) {
      file.setAttribute('data-cat-import', '1');
      file.addEventListener('change', function(){
        var f = (this.files && this.files[0]) || null;
        this.value = '';
        if (!f) return;
        if (f.size > 4 * 1024 * 1024) { toast('文件超过 4MB，请确认是本扩展「导出分类」生成的 JSON'); return; }
        var fr = new FileReader();
        fr.onload = function(){ importCat(String(fr.result == null ? '' : fr.result)); };
        fr.onerror = function(){ toast('文件读取失败，请重试'); };
        try { fr.readAsText(f, 'utf-8'); } catch (e) { toast('当前环境不支持读取该文件'); }
      });
    }
  }

  /* ================= 分类索引与层级辅助（拖拽升降级复用） ================= */
  function catIndex(id){
    for (var i = 0; i < state.cats.length; i++) { if (state.cats[i] && state.cats[i].id === id) return i; }
    return -1;
  }
  function insertCatAt(idx, cat){
    if (idx < 0 || idx > state.cats.length) idx = state.cats.length;
    state.cats.splice(idx, 0, cat);
  }
  /* 批次没有独立分类 id：升级为独立分类后才能拥有「内部/下方」这类层级关系 */
  function upgradeBatchToCat(catId, key){
    var keyTs = tsOfKey(key) || Date.now();
    var name = batchShortName(key) || ('收纳 ' + keyTs);
    var newCat = { id: uid(), name: name };
    var idx = catIndex(catId);
    insertCatAt(idx < 0 ? state.cats.length : idx + 1, newCat);
    state.links.forEach(function(l){
      if (l && l.cat === catId && batchIdOf(l) === key) {
        l.cat = newCat.id;
        /* 升级后条目脱离批次归属，避免新分类又被识别成「临时收纳」下的批次 */
        if (l.b != null) delete l.b;
      }
    });
    /* 批次级状态一起搬过去，升级后标识不丢 */
    var oldTid = tidBatch(catId, key), store = metaStore();
    if (store[oldTid]) { store[tidCat(newCat.id)] = store[oldTid]; delete store[oldTid]; }
    if (activeBatch === key) setActiveBatch(null);
    if (typeof activeCat !== 'undefined' && activeCat === catId) { activeCat = newCat.id; }
    save();
    return newCat;
  }

  /* ================= 排序 / 去重 / 移动 ================= */
  function targetSlots(t){
    var idxs = [], items = [];
    state.links.forEach(function(l, i){
      if (!l) return;
      var hit = t.kind === 'cat' ? l.cat === t.catId : (l.cat === t.catId && batchIdOf(l) === t.key);
      if (hit) { idxs.push(i); items.push(l); }
    });
    return { idxs: idxs, items: items };
  }
  function sortTarget(t){
    if (isLocked(t.tid)) { toast('「' + t.name + '」已锁定，请先解锁'); return; }
    var sl = targetSlots(t);
    if (sl.items.length < 2) { toast('少于 2 项，无需排序'); return; }
    openForm({
      title: '排序 · ' + t.name,
      fields: [{
        key: 'by', label: '排序方式', type: 'select', value: 'time-desc',
        options: [
          { value: 'time-desc', label: '收纳时间：新 → 旧' },
          { value: 'time-asc', label: '收纳时间：旧 → 新' },
          { value: 'title-asc', label: '名称：A → Z' },
          { value: 'title-desc', label: '名称：Z → A' }
        ]
      }],
      onSubmit: function(d){
        var by = d.by || 'time-desc';
        var cmp = function(a, b){
          if (by === 'title-asc' || by === 'title-desc') {
            var r = String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hans-CN');
            return by === 'title-asc' ? r : -r;
          }
          var ta = tsOfKey(batchIdOf(a)) || 0, tb = tsOfKey(batchIdOf(b)) || 0;
          if (ta === tb) {
            var r2 = String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hans-CN');
            return by === 'time-asc' ? r2 : -r2;
          }
          return by === 'time-asc' ? ta - tb : tb - ta;
        };
        var sorted = sl.items.slice().sort(cmp);
        /* 只在本组占用的槽位内重排：与 persistOrder 的「占用槽位」策略一致，不打乱其它分类/批次的既有顺序 */
        sl.idxs.forEach(function(gi, k){ state.links[gi] = sorted[k]; });
        save(); renderCats(); renderGrid(); updateBar();
        toast('已重排 ' + sorted.length + ' 项（' + by + '）');
        return true;
      }
    });
  }
  function dedupeTarget(t){
    if (isLocked(t.tid)) { toast('「' + t.name + '」已锁定，请先解锁'); return; }
    var seen = Object.create(null), drop = [];
    var list = t.kind === 'cat' ? state.links.filter(function(l){ return l && l.cat === t.catId; }) : linksOf(t);
    list.forEach(function(l){
      if (!l) return;
      var key = isFolder(l) ? ('F:' + l.id) : String(l.url || '').trim().toLowerCase();
      if (!key) return;
      if (seen[key]) drop.push(l.id); else seen[key] = 1;
    });
    if (!drop.length) { toast('「' + t.name + '」里没有重复项'); return; }
    confirmBox('移除重复项', '「' + t.name + '」中有 ' + drop.length + ' 条重复链接（同一地址只保留第一条），确认移除？', function(){
      removeLinks(drop);
      renderCats(); renderGrid(); updateBar();
      toast('已移除 ' + drop.length + ' 个重复项');
    }, '移除');
  }
  function moveTarget(t){
    if (isLocked(t.tid)) { toast('「' + t.name + '」已锁定，请先解锁'); return; }
    var opts = [];
    state.cats.forEach(function(c){
      if (!c || c.id === t.catId) return;
      opts.push({ value: c.id, label: String(c.name || '未命名') });
    });
    if (!opts.length) { toast('没有可移动到的其它分类'); return; }
    openForm({
      title: '移动 · ' + t.name,
      head: "<p class='field-tip'>批次条目移动到其它分类后会归入该分类的「早前收纳」（批次标识仅在同一收纳分类内有效）。</p>",
      fields: [{ key: 'to', label: '移动到', type: 'select', value: opts[0].value, options: opts }],
      onSubmit: function(d){
        var to = d.to;
        if (!to || catIndex(to) < 0) { toast('目标分类不存在'); return false; }
        var ids = linksOf(t).map(function(l){ return l.id; });
        var n = 0;
        ids.forEach(function(id){
          var l = null;
          for (var i = 0; i < state.links.length; i++) { if (state.links[i] && state.links[i].id === id) { l = state.links[i]; break; } }
          if (!l) return;
          l.cat = to;
          if (has(l, 'b')) delete l.b;
          n++;
        });
        if (t.kind === 'batch' && n) setActiveBatch(null);
        save(); renderCats(); renderGrid(); updateBar();
        toast('已移动 ' + n + ' 条到「' + catNameOf(to) + '」');
        return true;
      }
    });
  }

  /* ================= 回收站 ================= */
  function trashStore(){
    if (!Array.isArray(state.trash)) state.trash = [];
    return state.trash;
  }
  function toTrash(t){
    if (t.kind === 'cat' && t.catId === batchCatId()) { toast('「临时收纳」是收纳总分类，不能移入回收站（请对具体批次操作）'); return; }
    if (isLocked(t.tid)) { toast('「' + t.name + '」已锁定，请先解锁'); return; }
    var list = linksOf(t);
    var extra = (t.kind === 'cat') ? '该分类本身也会被移除' : '';
    confirmBox('移至回收站', '将把「' + t.name + '」（' + list.length + ' 项）移入回收站' + (extra ? '，' + extra : '') + '。回收站中可一键恢复。', function(){
      trashPush(t, list);
    }, '移入回收站');
  }
  function trashPush(t, list){
    var store = trashStore();
    store.push({
      tid: t.tid,
      kind: t.kind,
      name: t.name,
      catId: t.catId,
      catName: catNameOf(t.catId),
      batchKey: t.kind === 'batch' ? t.key : '',
      at: Date.now(),
      links: clone(list) || []
    });
    if (store.length > 120) state.trash = store.slice(-120);
    var ids = list.map(function(l){ return l.id; });
    removeLinks(ids, t.kind === 'cat' ? t.catId : null);
    if (t.kind === 'batch') setActiveBatch(null);
    save(); renderCats(); renderGrid(); updateBar();
    toast('已移入回收站：' + t.name + '（' + ids.length + ' 项）');
  }
  function restoreTrashAt(idx){
    var store = trashStore();
    var r = store[idx];
    if (!r) return;
    if (catIndex(r.catId) < 0) {
      /* 所属分类已不存在：分类型回收记录重建同名分类，其余记录落到第一个分类，避免丢条目 */
      if (r.kind === 'cat') state.cats.push({ id: r.catId, name: r.name });
      else {
        var fallback = state.cats[0] ? state.cats[0].id : '';
        if (!fallback) {
          var nc = { id: uid(), name: '恢复的收纳' };
          state.cats.push(nc);
          fallback = nc.id;
        }
        r.catId = fallback;
      }
    }
    var links = r.links || [];
    var n = 0;
    links.forEach(function(l){
      if (!l || !l.id) return;
      var dup = false;
      for (var i = 0; i < state.links.length; i++) { if (state.links[i] && state.links[i].id === l.id) { dup = true; break; } }
      if (dup) l.id = uid();
      l.cat = r.catId;
      if (r.kind === 'batch' && r.batchKey) l.b = r.batchKey;
      state.links.push(l);
      n++;
    });
    if (r.tid && metaStore()[r.tid] === undefined) { /* 状态标记无需随恢复重建，留空即可 */ }
    store.splice(idx, 1);
    save(); renderCats(); renderGrid(); updateBar();
    toast('已恢复「' + r.name + '」：' + n + ' 项');
  }
  function openTrashMenu(pos){
    var store = trashStore();
    if (!store.length) { toast('回收站为空'); return; }
    var items = [];
    for (var i = store.length - 1; i >= 0 && items.length < 14; i--) {
      var r = store[i];
      items.push({ label: r.name + ' · ' + (r.links || []).length + ' 项', key: 'r:' + i, tip: '恢复到「' + (r.catName || '原分类') + '」' });
    }
    items.push({ sep: true });
    items.push({ label: '清空回收站', key: 'empty', danger: true });
    openCtx(items, menuPos(pos), function(key){
      if (key === 'empty') {
        confirmBox('清空回收站', '将永久删除回收站中的 ' + store.length + ' 条记录，无法恢复。', function(){
          state.trash = [];
          save(); updateBar();
          toast('回收站已清空');
        }, '清空');
        return;
      }
      restoreTrashAt(parseInt(String(key).slice(2), 10));
    });
  }

  /* ================= 批次拖拽升降级的数据操作 ================= */
  /* 磁贴 → 批次：只改 cat / b 两个字段，磁贴自身字段与坐标视图保持，其余分类排序不受影响 */
  function moveLinkToBatch(linkId, catId, key){
    var l = null;
    for (var i = 0; i < state.links.length; i++) { if (state.links[i] && state.links[i].id === linkId) { l = state.links[i]; break; } }
    if (!l) return false;
    if (key && isLocked(tidBatch(catId, key))) { toast('目标批次已锁定，不能接收磁贴'); return false; }
    if (isFolder(l)) { toast('文件夹磁贴暂不支持移入批次，请先解散文件夹'); return false; }
    var same = (l.cat === catId && batchIdOf(l) === (key || l.b));
    if (same) return false;
    l.cat = catId;
    if (key) l.b = key; else if (has(l, 'b')) delete l.b;
    save(); renderCats(); renderGrid(); updateBar();
    toast('已移入批次「' + (key ? batchShortName(key) : '早前收纳') + '」');
    return true;
  }
  /* 批次 → 独立顶级分类：名称沿用批次的时间日期名（有自定义名称时用自定义名），条目随迁 */
  function upgradeBatch(catId, key){
    if (!catId || !key) return null;
    if (isLocked(tidBatch(catId, key))) { toast('该批次已锁定，请先解锁再拖出'); return null; }
    var cat = upgradeBatchToCat(catId, key);
    renderCats(); renderGrid(); updateBar();
    activeCat = cat.id;
    setActiveBatch(null);
    toast('已升级为独立分类：' + cat.name + '（' + (state.links.filter(function(l){ return l && l.cat === cat.id; }).length) + ' 项）');
    return cat;
  }
  /* 独立分类 → 批次（降级）：targetCatId 必须是「临时收纳」，key 为空时用当前时间生成新批次 */
  function downgradeCat(catId, key){
    if (!catId) return false;
    var dst = batchCatId();
    if (!dst) { toast('缺少「临时收纳」分类，无法降级'); return false; }
    if (catId === dst) return false;
    if (isLocked(tidCat(catId))) { toast('该分类已锁定，请先解锁再拖入'); return false; }
    var c = null;
    for (var i = 0; i < state.cats.length; i++) { if (state.cats[i] && state.cats[i].id === catId) { c = state.cats[i]; break; } }
    if (!c) return false;
    var batchKey = key || ('t' + Date.now());
    var n = 0;
    state.links.forEach(function(l){
      if (l && l.cat === catId) { l.cat = dst; l.b = batchKey; n++; }
    });
    state.cats = state.cats.filter(function(x){ return x && x.id !== catId; });
    var store = metaStore();
    if (store[tidCat(catId)]) { store[tidBatch(dst, batchKey)] = store[tidCat(catId)]; delete store[tidCat(catId)]; }
    if (typeof activeCat !== 'undefined' && activeCat === catId) activeCat = dst;
    catOpen[dst] = true;
    /* 降级只在新批次所属的「临时收纳」视图或「全部」视图下选中该批次，
       否则当前选中的其它分类会因批次过滤而显示为空 */
    setActiveBatch((activeCat === dst || activeCat === 'all') ? batchKey : null);
    save(); renderCats(); renderGrid(); updateBar();
    toast('已将「' + c.name + '」降级为批次（' + n + ' 项）');
    return true;
  }
  /* 批次之间直接互换落位：仅改名不移动数据（用于同一「临时收纳」内调整批次先后） */
  function swapBatchOrder(catId, srcKey, dstKey, after){
    var list = batchesOfCat(catId).filter(function(b){ return b.key !== 'legacy'; });
    var keys = list.map(function(b){ return b.key; });
    var from = keys.indexOf(srcKey), to = keys.indexOf(dstKey);
    if (from < 0 || to < 0 || from === to) return false;
    var moved = keys.splice(from, 1)[0];
    if (from < to) to--;
    if (after) to++;
    keys.splice(to, 0, moved);
    /* 批次时间戳即排序依据：按新顺序重新分配「等间距」的时间戳（保持单调，便于与真实收纳时间近似） */
    var base = tsOfKey(keys[0]) || Date.now();
    var step = 60000;
    var map = Object.create(null);
    keys.forEach(function(k, i){ map[k] = 't' + (base + i * step); });
    state.links.forEach(function(l){
      if (l && l.cat === catId && map[batchIdOf(l)]) l.b = map[batchIdOf(l)];
    });
    save(); renderCats(); renderGrid(); updateBar();
    return true;
  }

  /* ================= 顶部收纳栏 UI ================= */
  function updateBar(){
    var tn = document.getElementById('collTrashCount');
    if (tn) {
      var c = trashStore().length;
      tn.textContent = c > 99 ? '99+' : String(c);
      tn.hidden = c === 0;
    }
  }
  function bindBar(){
    var trash = document.getElementById('collTrash');
    if (trash) trash.addEventListener('click', function(e){ e.stopPropagation(); openTrashMenu({ el: trash }); });
  }

  /* ================= init ================= */
  function init(){
    try {
      bindBar();
      bindImport();          /* V1.2.9：分类标题行的「导入分类」入口（按钮 + 隐藏 file input） */
      updateBar();
      /* V1.2.0：收纳区首次进入时自动展开「临时收纳」的批次列表，
       * 让批次子项（上下文菜单与拖拽升降级入口）开箱可见；
       * 用户点击收起后不再自动展开（catOpenState 为显式状态）。 */
      var cid = batchCatId();
      var T = B.tiles;
      if (cid && T && T.batchesOfCat && T.catOpenState && T.toggleCatSubs
          && !T.catOpenState(cid) && T.batchesOfCat(cid).length > 0) {
        T.toggleCatSubs(cid);
      }
    } catch (e) {}
  }

  B.collect = {
    init: init,
    /* 侧栏渲染协作（供 tiles.js renderCats 调用） */
    sortCats: sortCats,
    catIcon: catIcon,
    badgeHTML: badgeHTML,
    tidCat: tidCat,
    tidBatch: tidBatch,
    isLocked: isLocked,
    batchNameOf: batchNameOf,
    batchCatId: batchCatId,
    /* 菜单入口（供 app.js 的点击 / 右键委托调用） */
    catMenu: catMenu,
    batchMenu: batchMenu,
    /* 状态查询（自测与排查用） */
    metaOf: metaOf,
    trashCount: function(){ return trashStore().length; },
    collectLinks: collectLinks,
    /* 拖拽协作 */
    dragBatch: function(v){ if (v === undefined) return batchDrag; batchDrag = v || null; return batchDrag; },
    moveLinkToBatch: moveLinkToBatch,
    upgradeBatch: upgradeBatch,
    downgradeCat: downgradeCat,
    swapBatchOrder: swapBatchOrder,
    /* 仅供沙箱自测：直接触发菜单动作 */
    _action: function(kind, catId, key, action){ return onAction(makeTarget(kind, catId, key), action); },
    _updateBar: updateBar,
    /* V1.2.9 分类导出 / 导入（自测与排查用） */
    exportPayload: exportPayload,
    importCat: importCat,
    checkPayload: checkPayload,
    _exportFormat: EXPORT_FORMAT,
    _exportVersion: EXPORT_VERSION
  };
})();
