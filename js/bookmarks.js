/* BinixOvO Tab · js/bookmarks.js —— 职责：浏览器书签一键导入
 *   通道 A（MV3 扩展环境，chrome.bookmarks 可用）：直接读取整棵书签树，并可选择导入范围（书签栏 / 其他书签 / 指定子文件夹）
 *   通道 B（双击 file:// 等非扩展环境）：由用户选择浏览器导出的 bookmarks.html，用 DOMParser 解析 DL/DT/H3/A 结构
 * 统一流程：解析 → 中间树模型 → 计算导入计划（分类/书签/重复跳过）→ 预览确认 → 落库（默认合并，清空需二次确认）
 * 依赖：core.js（$ / $$ / esc / uid / toast）、storage.js（state / save）、tiles.js（normUrl / hostOf / render / confirmBox）
 * 暴露：window.Binix.bookmarks */

/* ================= URL 归一化去重键 ================= */
/* 规则：忽略协议大小写、去末尾斜杠、去 hash；保留查询串（?id=1 与无参属于不同页面） */
function bmKey(u){
  var s = normUrl(u);                       /* 复用 tiles.js：补协议、仅接受 http(s)、非法值返回空 */
  if (!s) return '';
  try {
    var x = new URL(s);
    return x.protocol.toLowerCase() + '//' + x.host.toLowerCase() +
           x.pathname.replace(/\/+$/, '') + x.search;   /* 丢弃 hash */
  } catch (e) { return s; }
}

/* 现有数据已占用的去重键（含文件夹磁贴内部的条目） */
function bmExistingKeys(){
  var set = Object.create(null);
  (state.links || []).forEach(function(l){
    if (!l) return;
    if (l.folder === true && Array.isArray(l.items)) {
      l.items.forEach(function(it){ var k = bmKey(it && it.url); if (k) set[k] = 1; });
      return;
    }
    var k = bmKey(l.url);
    if (k) set[k] = 1;
  });
  return set;
}

/* ================= 中间树模型 =================
 * node = { id, name, path:[名称...], links:[{title,url}], children:[node] }
 * 所有通道都归一到这个结构，后续计划与落库逻辑完全共用 */
function bmCleanName(s){
  var v = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  if (!v) v = '未命名';
  return v.slice(0, 24);                    /* 与既有分类命名长度约定保持一致 */
}
function bmNode(name, path, id){
  return { id: id || '', name: name || '', path: path || [], links: [], children: [] };
}
function bmCountLinks(n){
  var c = (n.links || []).length;
  (n.children || []).forEach(function(ch){ c += bmCountLinks(ch); });
  return c;
}
function bmFindById(n, id){
  if (!n) return null;
  if (n.id === id) return n;
  for (var i = 0; i < (n.children || []).length; i++) {
    var got = bmFindById(n.children[i], id);
    if (got) return got;
  }
  return null;
}
function bmWalkAll(n, fn, depth){
  fn(n, depth || 0);
  (n.children || []).forEach(function(ch){ bmWalkAll(ch, fn, (depth || 0) + 1); });
}

/* ================= 通道 A：chrome.bookmarks 书签树 ================= */
function bmChromeApi(){
  try {
    if (typeof chrome !== 'undefined' && chrome && chrome.bookmarks &&
        typeof chrome.bookmarks.getTree === 'function') return chrome.bookmarks;
  } catch (e) {}
  return null;
}
function bmFromChrome(node, parentPath){
  var name = bmCleanName(node && node.title);
  var cur = bmNode(name, (parentPath || []).concat([name]), String(node && node.id));
  Array.prototype.slice.call((node && node.children) || []).forEach(function(ch){
    if (!ch) return;
    if (ch.url) {
      var u = normUrl(ch.url);
      if (!u) return;
      var t = String(ch.title || '').trim() || hostOf(u) || u;
      cur.links.push({ title: t.slice(0, 60), url: u });
      return;
    }
    cur.children.push(bmFromChrome(ch, cur.path));
  });
  return cur;
}
/* Chrome getTree 的根节点 title 为空，其 children 即「书签栏 / 其他书签 / 移动设备书签」 */
function bmRootFromChrome(roots){
  var root = bmNode('', [], '__root__');
  Array.prototype.slice.call(roots || []).forEach(function(r){
    if (!r) return;
    if (r.url) {                                  /* 极端情况：根节点下直接挂链接 */
      var u = normUrl(r.url);
      if (u) root.links.push({ title: (String(r.title || '').trim() || hostOf(u) || u).slice(0, 60), url: u });
      return;
    }
    root.children.push(bmFromChrome(r, []));
  });
  return root;
}

/* ================= 通道 B：bookmarks.html（DL/DT/H3/A） ================= */
function bmWalkDl(dl, node){
  Array.prototype.slice.call(dl.children || []).forEach(function(dt){
    if (!dt || dt.tagName !== 'DT') return;
    var h3 = null, a = null, sub = null;
    Array.prototype.slice.call(dt.children || []).forEach(function(ch){
      var tg = ch.tagName;
      if (tg === 'H3' && !h3) h3 = ch;
      else if (tg === 'A' && !a) a = ch;
      else if (tg === 'DL' && !sub) sub = ch;
    });
    if (h3) {                                        /* 文件夹 → 新分类层级 */
      var name = bmCleanName(h3.textContent);
      var child = bmNode(name, node.path.concat([name]), '');
      child.id = '@' + child.path.join('/');         /* HTML 通道用「层级路径」作为稳定 id */
      node.children.push(child);
      if (sub) bmWalkDl(sub, child);
      return;
    }
    if (a) {                                         /* 链接 → 归属当前最深分类 */
      var url = normUrl(a.getAttribute('href') || a.href || '');
      if (!url) return;
      var title = String(a.textContent || '').trim() || hostOf(url) || url;
      node.links.push({ title: title.slice(0, 60), url: url });
    }
  });
}
/* 返回 null 表示文件格式不符（无 <DL> 结构） */
function bmParseHtml(text){
  var src = String(text == null ? '' : text);
  if (!src.trim()) return null;
  var doc = null;
  try { doc = new DOMParser().parseFromString(src, 'text/html'); } catch (e) { return null; }
  var rootDl = doc ? doc.querySelector('dl') : null;
  if (!rootDl) return null;
  var root = bmNode('', [], '__root__');
  bmWalkDl(rootDl, root);
  return root;
}

/* ================= 范围过滤 ================= */
/* ids：勾选的顶层节点 id 列表（'__root__' 表示根级散落书签）；subId：指定子文件夹 id（非空时覆盖勾选） */
function bmPickScope(root, ids, subId){
  if (subId) {
    var found = bmFindById(root, subId);
    if (!found || found.id === '__root__') return null;
    var wrap = bmNode('', [], '__root__');
    wrap.children.push(found);
    return wrap;
  }
  var keep = ids || [];
  var out = bmNode('', [], '__root__');
  out.links = keep.indexOf('__root__') >= 0 ? root.links.slice() : [];
  out.children = root.children.filter(function(n){ return keep.indexOf(n.id) >= 0; });
  return out;
}

/* ================= 导入计划 ================= */
/* 规则：文件夹映射为分类（沿用文件夹名，同名分类合并、不新建重复分类）；
 *      去重按 URL 归一化键（bmKey），与现有数据及本次导入内部双重去重，重复计入 skipped */
function bmBuildPlan(root){
  var exist = bmExistingKeys();
  var nameSet = Object.create(null);
  state.cats.forEach(function(c){ nameSet[String(c.name || '').trim()] = 1; });

  var groups = [], idx = Object.create(null);
  var seen = Object.create(null);
  var skipped = 0, total = 0, invalid = 0;

  function groupOf(name, path){
    var key = String(name || '').trim() || '未命名';
    if (!idx[key]) {
      idx[key] = { name: key, path: (path && path.length ? path : [key]), links: [], merge: !!nameSet[key] };
      groups.push(idx[key]);
    }
    return idx[key];
  }
  bmWalkAll(root, function(node){
    if (!node || !node.links || !node.links.length) return;
    var g = groupOf(node.name || (node.path.length ? node.path[node.path.length - 1] : '未分类'), node.path);
    node.links.forEach(function(l){
      var k = bmKey(l.url);
      if (!k) { invalid++; return; }
      if (exist[k] || seen[k]) { skipped++; return; }   /* 已存在 / 本次内重复 → 跳过 */
      seen[k] = 1;
      g.links.push({ title: l.title || hostOf(l.url) || l.url, url: l.url });
      total++;
    });
  });
  groups = groups.filter(function(g){ return g.links.length > 0; });   /* 无可导入链接的分类不建 */
  var merged = groups.filter(function(g){ return g.merge; }).length;
  return {
    groups: groups,
    catCount: groups.length,
    newCount: groups.length - merged,
    mergeCount: merged,
    total: total,
    skipped: skipped,
    invalid: invalid
  };
}

/* ================= 落库 ================= */
function bmApply(plan, clearFirst){
  if (!plan) return;
  if (clearFirst) {                                  /* 清空为显式选择 + 二次确认后才走到这里 */
    state.cats = [];
    state.links = [];
  }
  var nameMap = Object.create(null);
  state.cats.forEach(function(c){ nameMap[String(c.name || '').trim()] = c.id; });
  var touched = 0;
  plan.groups.forEach(function(g){
    var cid = nameMap[g.name];
    if (!cid) {
      var c = { id: uid(), name: g.name };
      state.cats.push(c);
      nameMap[g.name] = c.id;
      cid = c.id;
    }
    g.links.forEach(function(l){
      state.links.push({ id: uid(), title: l.title, url: l.url, cat: cid });
    });
    touched++;
  });
  activeCat = 'all';
  try { if (window.Binix && window.Binix.freelayout && window.Binix.freelayout.normalize) window.Binix.freelayout.normalize(); } catch (e) {}
  save();
  render();              /* 内部 renderGrid → icoApplyGrid：新磁贴自动走既有图标获取与缓存，失败回退字母色块 */
  renderSettings();
  toast('成功导入 ' + plan.total + ' 个书签到 ' + touched + ' 个分类' +
        (plan.skipped ? '，跳过 ' + plan.skipped + ' 个重复' : ''));
}

/* ================= 预览确认弹窗 ================= */
function bmShowPreview(plan){
  var body = $('#modalBody');
  var list = plan.groups.slice(0, 40).map(function(g){
    var tag = g.merge ? '<i class="bm-tag">合并</i>' : '<i class="bm-tag new">新建</i>';
    return "<div class='bm-row'><span class='bm-nm'>" + esc(g.name) + '</span>' +
           "<span class='bm-ct'>" + g.links.length + ' 个</span>' + tag + '</div>';
  }).join('');
  if (plan.groups.length > 40) list += "<div class='bm-more'>…另有 " + (plan.groups.length - 40) + ' 个分类</div>';
  body.innerHTML =
    "<div class='bm-sum'>" +
      "<div class='bm-kv'><span>分类</span><b>" + plan.catCount + " 个</b><i>新建 " + plan.newCount + ' · 合并同名 ' + plan.mergeCount + '</i></div>' +
      "<div class='bm-kv'><span>书签</span><b>" + plan.total + " 个</b><i>将写入对应分类</i></div>" +
      "<div class='bm-kv'><span>重复跳过</span><b>" + plan.skipped + " 个</b><i>URL 归一化后已存在</i></div>" +
    '</div>' +
    "<div class='bm-cats'>" + list + '</div>' +
    "<div class='bm-mode'>" +
      "<label class='bm-radio'><input type='radio' name='bmMode' value='merge' checked><span><b>仅合并</b>（默认）保留现有磁贴与分类，书签并入同名分类</span></label>" +
      "<label class='bm-radio'><input type='radio' name='bmMode' value='replace'><span><b>先清空再导入</b>删除现有全部磁贴与分类（需二次确认）</span></label>" +
    '</div>';
  $('#modalTitle').textContent = '导入预览';
  $('#modalOk').textContent = '导入';
  $('#modalOk').classList.remove('danger');
  modalSubmit = function(){
    var picked = $("input[name='bmMode']:checked", body);
    var mode = picked ? picked.value : 'merge';
    closeModal();
    if (mode === 'replace') {                    /* 清空属破坏性操作：必须二次确认 */
      confirmBox('确认清空现有数据？',
        '将先删除现有 ' + state.cats.length + ' 个分类、' + state.links.length + ' 个磁贴，再导入 ' + plan.total + ' 个书签。清空后无法撤销。',
        function(){ bmApply(plan, true); }, '确认清空并导入');
      return false;                              /* 已自行接管弹窗，阻止外层再次 closeModal */
    }
    bmApply(plan, false);                        /* 默认合并：保留现有磁贴 */
    return false;
  };
  $('#modal').classList.add('show');
}

/* ================= 范围选择弹窗（仅扩展通道） ================= */
function bmShowScope(root){
  var body = $('#modalBody');
  var rows = root.children.map(function(n){
    return "<label class='bm-row pick'><input type='checkbox' class='bm-scope' value='" + esc(n.id) + "' checked>" +
           "<span class='bm-nm'>" + esc(n.name) + '</span>' +
           "<span class='bm-ct'>" + bmCountLinks(n) + ' 个</span></label>';
  }).join('');
  if (root.links.length) {
    rows += "<label class='bm-row pick'><input type='checkbox' class='bm-scope' value='__root__' checked>" +
            "<span class='bm-nm'>（根级书签）</span><span class='bm-ct'>" + root.links.length + ' 个</span></label>';
  }
  var opts = ["<option value=''>不指定（按上方勾选的文件夹导入）</option>"];
  bmWalkAll(root, function(n, depth){
    if (!n.id || n.id === '__root__') return;
    var pad = new Array(depth + 1).join('　');
    opts.push("<option value='" + esc(n.id) + "'>" + pad + esc(n.name) + ' (' + bmCountLinks(n) + ')</option>');
  });
  body.innerHTML =
    "<p class='confirm-msg'>已检测到扩展环境，可直接读取浏览器书签整棵树，无需手动导出文件。选择要导入的范围：</p>" +
    "<div class='bm-cats pick'>" + (rows || "<div class='bm-row'><span class='bm-nm'>浏览器书签为空</span></div>") + '</div>' +
    "<label class='field'><span>指定子文件夹（选中后只导入该文件夹）</span><select id='bmSubSel'>" + opts.join('') + '</select></label>';
  $('#modalTitle').textContent = '选择导入范围';
  $('#modalOk').textContent = '下一步';
  $('#modalOk').classList.remove('danger');
  modalSubmit = function(){
    var sub = ($('#bmSubSel') || {}).value || '';
    var ids = $$('.bm-scope', body).filter(function(el){ return el.checked; }).map(function(el){ return el.value; });
    if (!sub && !ids.length) { toast('请至少选择一个要导入的文件夹'); return false; }
    var picked = bmPickScope(root, ids, sub);
    if (!picked) { toast('未找到所选文件夹，请重新选择'); return false; }
    closeModal();
    bmStartPreview(picked);
    return false;     /* 已自行关闭弹窗，阻止外部再次提交 */
  };
  $('#modal').classList.add('show');
}

/* ================= 入口编排 ================= */
/* 统一入口：扩展环境走直读通道，否则走 HTML 文件通道（file:// 双击打开即走此分支） */
function startImport(){
  var api = bmChromeApi();
  if (api) { bmExtImport(api); return; }
  var input = $('#fileBookmark');
  if (!input) { toast('书签文件选择框缺失，请刷新页面重试'); return; }
  input.click();
}
function bmExtImport(api){
  try {
    api.getTree(function(nodes){
      var last = (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) ? chrome.runtime.lastError : null;
      if (last) {
        toast('读取书签失败：' + (last.message || '权限未授予，请在扩展管理页授予「书签」权限'));
        return;
      }
      if (!nodes || !nodes.length) { toast('浏览器书签为空，没有可导入的内容'); return; }
      var roots = (nodes[0] && nodes[0].children) ? nodes[0].children : nodes;
      var root = bmRootFromChrome(roots);
      if (!root.children.length && !root.links.length) { toast('浏览器书签为空，没有可导入的内容'); return; }
      bmShowScope(root);
    });
  } catch (e) {
    toast('读取书签失败：' + (e && e.message ? e.message : '接口不可用'));
  }
}
/* HTML 文件通道：FileReader 读取后解析 */
function handleFile(file){
  if (!file) return;
  var fr = new FileReader();
  fr.onload = function(){
    var root = bmParseHtml(String(fr.result || ''));
    if (!root) {
      toast('未识别该书签文件：请选择浏览器「导出书签」生成的 HTML（.html / .htm）');
      return;
    }
    bmStartPreview(root);
  };
  fr.onerror = function(){ toast('书签文件读取失败，请重试'); };
  fr.readAsText(file, 'utf-8');
}
/* 解析结果 → 计划 → 预览（保留旧函数名 parseBookmarks 供外部与历史脚本调用） */
function bmStartPreview(root){
  var plan = bmBuildPlan(root);
  if (!plan.total) {
    if (plan.skipped) toast('这些书签已存在，无需重复导入（跳过 ' + plan.skipped + ' 个重复）');
    else toast('未解析到可导入的书签链接，请确认文件内容');
    return;
  }
  bmShowPreview(plan);
}
function parseBookmarks(text){
  var root = bmParseHtml(text);
  if (!root) { toast('未识别该书签文件，请确认是浏览器导出的 HTML'); return; }
  bmStartPreview(root);
}

/* ---- 命名空间登记（便于调试、外部扩展与自动化验证） ---- */
window.Binix = window.Binix || {};
window.Binix.bookmarks = {
  startImport: startImport,
  handleFile: handleFile,
  parseBookmarks: parseBookmarks,
  parseHtml: bmParseHtml,
  buildPlan: bmBuildPlan,
  applyPlan: bmApply,
  pickScope: bmPickScope,
  rootFromChrome: bmRootFromChrome,
  key: bmKey,
  isExt: function(){ return !!bmChromeApi(); },
  showScope: bmShowScope,
  showPreview: bmShowPreview,
  startPreview: bmStartPreview
};
