/* BinixOvO Tab · js/wgt-ext.js —— 职责：设置面板「小组件插件」开关
 * 用途：识别并启停独立安装的「BinixOvO 小组件」（BinixOvO_Widgets_Ext）扩展
 * 依赖：无（仅在扩展环境使用 chrome.management，普通 file:// 打开时自动降级为只读提示）
 * 暴露：window.Binix.wgtExt
 *
 * 设计要点：
 *   1) 唯一真相源是浏览器里该扩展的真实启用状态，开关不做本地持久化，避免与扩展管理页状态漂移；
 *   2) 未安装 / 非扩展环境时开关进入禁用态并给出加载指引，所有分支都不抛异常、不打印报错；
 *   3) 监听 management.onEnabled / onDisabled / onInstalled / onUninstalled，
 *      外部在扩展管理页操作后本页开关会即时跟随（双向同步）。
 */
(function(){
  var EXT_NAME = 'BinixOvO 小组件';          /* 扩展 manifest 里的 name */
  var EXT_NAME_ALT = 'BinixOvO_Widgets_Ext'; /* 兜底：按目录名命名的情形 */
  var PANEL_PAGE = 'panel.html';             /* 小组件扩展的面板页 */
  var ENTRY_ID = 'wgtEntry';                 /* 新标签页工具栏上的唯一小组件入口 */
  var SW_ID = 'wgtExtSw';
  var STATE_ID = 'wgtExtState';

  var st = { supported: false, checked: false, installed: false, enabled: false, id: '', name: '' };
  var busy = false;
  var pending = null;

  function escL(s){
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function mgmt(){
    try {
      if (typeof chrome === 'undefined' || !chrome || !chrome.management) return null;
      var m = chrome.management;
      return (typeof m.getAll === 'function' && typeof m.setEnabled === 'function') ? m : null;
    } catch (e) { return null; }
  }
  function lastErr(){
    try {
      return (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) ? chrome.runtime.lastError : null;
    } catch (e) { return null; }
  }
  function say(msg, action, onAction){
    try { if (window.Binix && window.Binix.utils && window.Binix.utils.toast) window.Binix.utils.toast(msg, action, onAction); } catch (e) {}
  }
  /* 在 getAll 结果里按扩展 ID 或名称定位小组件插件（ID 优先，重装后 ID 变化仍能按名称命中） */
  function pick(list){
    var arr = list || [];
    for (var i = 0; i < arr.length; i++) {
      var x = arr[i];
      if (!x || x.type !== 'extension') continue;
      if (st.id && x.id === st.id) return x;
      var n = String(x.name || '');
      if (n === EXT_NAME || n === EXT_NAME_ALT || n.indexOf(EXT_NAME) === 0) return x;
    }
    return null;
  }
  function apply(x){
    st.checked = true;
    st.installed = !!x;
    st.enabled = !!(x && x.enabled);
    if (x) { st.id = x.id || ''; st.name = x.name || EXT_NAME; }
    else if (!st.id) { st.name = ''; }
  }

  /* ---- 查询真实状态（扩展环境 → chrome.management；其它环境 → supported=false） ---- */
  function refresh(){
    if (pending) return pending;
    var m = mgmt();
    st.supported = !!m;
    if (!m) {
      st.checked = true; st.installed = false; st.enabled = false;
      pending = null;
      return Promise.resolve(st);
    }
    pending = new Promise(function(res){
      try {
        m.getAll(function(list){
          var le = lastErr();
          if (le) { st.checked = true; st.installed = false; st.enabled = false; }
          else apply(pick(list));
          pending = null;
          res(st);
        });
      } catch (e) {
        st.checked = true; st.installed = false; st.enabled = false;
        pending = null; res(st);
      }
    });
    return pending;
  }

  /* ---- 切换启用状态：写入浏览器后回读，确保 UI 反映真实结果 ---- */
  function setEnabled(on){
    var m = mgmt();
    if (!m) { say('需以扩展方式加载本页才能管理小组件插件'); return Promise.resolve(false); }
    if (!st.installed || !st.id) { say('未检测到小组件插件，请先按指引加载'); return Promise.resolve(false); }
    if (busy) return Promise.resolve(false);
    busy = true; syncDom();
    return new Promise(function(res){
      try {
        m.setEnabled(st.id, !!on, function(){
          var le = lastErr();
          if (le) {
            busy = false;
            var msg = String(le.message || '');
            say('切换失败：' + (msg || '浏览器拒绝了该操作'));
            refresh().then(function(){ busy = false; syncDom(); res(false); });
            return;
          }
          refresh().then(function(){
            busy = false;
            syncDom();
            say(st.enabled ? '已启用小组件插件' : '已停用小组件插件');
            res(!!st.enabled);
          });
        });
      } catch (e) {
        busy = false; syncDom(); res(false);
      }
    });
  }

  /* ---- 新标签页工具栏入口：全页唯一的小组件入口，仅在插件已安装并启用时显示 ---- */
  function entryBtn(){ return document.getElementById(ENTRY_ID); }
  function entryOpen(){
    refresh().then(function(){
      syncDom();
      if (st.installed && st.enabled) openPanel();
      else say('小组件插件当前未启用，请在设置面板中开启');
    });
  }
  function syncEntry(){
    var b = entryBtn();
    if (!b) return;
    if (!b.__wgBound) {
      b.__wgBound = 1;
      b.addEventListener('click', function(e){ e.preventDefault(); entryOpen(); });
    }
    if (st.installed && st.enabled) {
      b.removeAttribute('hidden');
      b.setAttribute('aria-hidden', 'false');
    } else {
      b.setAttribute('hidden', '');
      b.setAttribute('aria-hidden', 'true');
    }
  }

  /* ---- 打开小组件面板：仅在插件已安装且已启用时可用 ---- */
  function openPanel(){
    if (!st.installed || !st.enabled || !st.id) { say('小组件插件未启用，无法打开面板'); return false; }
    var url = 'chrome-extension://' + st.id + '/' + PANEL_PAGE;
    var opened = false;
    try {
      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: url }, function(){ lastErr(); });
        opened = true;
      }
    } catch (e) { opened = false; }
    if (!opened) { try { opened = !!window.open(url, '_blank'); } catch (e2) { opened = false; } }
    if (!opened) say('无法自动打开，请点击工具栏的小组件图标');
    return opened;
  }
  /* ---- 打开扩展管理页（未安装时给加载指引，不强行跳转失败） ---- */
  function openExtPage(){
    var ok = false;
    try {
      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: 'edge://extensions/' }, function(){
          var le = lastErr();
          if (le) say('请手动在地址栏打开 edge://extensions/');
        });
        ok = true;
      }
    } catch (e) { ok = false; }
    if (!ok) say('请手动在地址栏打开 edge://extensions/');
    return ok;
  }

  function stateKey(){
    if (!st.supported) return 'unsupported';
    if (!st.checked) return 'pending';
    if (!st.installed) return 'missing';
    return st.enabled ? 'on' : 'off';
  }
  function stateHtml(){
    var k = stateKey();
    if (k === 'unsupported') {
      return "<div class='wgt-ext-line'><span class='wgt-ext-dot'></span><span>当前以普通网页方式打开（file://），浏览器不允许网页管理扩展。以扩展方式加载本页后即可在此开关。</span></div>";
    }
    if (k === 'pending') {
      return "<div class='wgt-ext-line'><span class='wgt-ext-dot wait'></span><span>正在检测本机是否已安装小组件插件…</span></div>";
    }
    if (k === 'missing') {
      return "<div class='wgt-ext-line warn'><span class='wgt-ext-dot warn'></span><span><b>未检测到「BinixOvO 小组件」插件</b>（开关暂不可用，不影响本页磁贴功能）</span></div>" +
        "<p class='tip' style='margin:6px 0 0'>加载方式：地址栏打开 <b>edge://extensions</b> → 打开「开发人员模式」→ 点「加载解压缩的扩展」→ 选择 <b>BinixOvO_Widgets_Ext</b> 文件夹；完成后回到本页点「重新检测」。</p>" +
        "<div class='wgt-ext-acts'><button class='btn' data-wgtext='open-ext-page' type='button'>打开扩展管理页</button><button class='btn' data-wgtext='recheck' type='button'>重新检测</button></div>";
    }
    var on = st.enabled;
    return "<div class='wgt-ext-line'><span class='wgt-ext-dot" + (on ? ' on' : '') + "'></span><span>已识别：<b>" + escL(st.name) + "</b>（" + (on ? '已启用' : '已停用') + "）</span></div>" +
      "<p class='tip' style='margin:6px 0 0'>开关直接改写该扩展在浏览器里的启用状态，与扩展管理页完全同步：开启后新标签页工具栏出现「小组件」入口，可直接打开插件的整页面板；停用后该入口隐藏、其工具栏图标变灰失效。</p>" +
      "<div class='wgt-ext-acts'><button class='btn' data-wgtext='open-panel' type='button'" + (on ? '' : ' disabled') + ">打开小组件面板</button><button class='btn' data-wgtext='recheck' type='button'>重新检测</button></div>";
  }

  /* ---- 设置面板里的一段 HTML（由 ui.js 的 renderSettings 拼进「磁贴」分区） ---- */
  function rowHtml(){
    if (!st.checked) refresh().then(syncDom);
    var dis = (!st.supported || !st.installed || busy);
    return "<div class='row' style='margin-top:16px'><span>小组件插件</span>" +
        "<div class='switch" + (st.enabled ? ' on' : '') + (dis ? ' is-disabled' : '') + "' id='" + SW_ID + "'" +
        " role='switch' aria-checked='" + (st.enabled ? 'true' : 'false') + "'" +
        " aria-label='启用或停用独立的 BinixOvO 小组件插件' tabindex='0'" +
        " title='" + (dis && st.supported && !st.installed ? '未检测到小组件插件，请先加载扩展' : '启用或停用独立安装的 BinixOvO 小组件扩展') + "'></div></div>" +
      "<p class='tip' style='margin:2px 0 0'>小组件已全部拆分为独立的「BinixOvO 小组件」扩展：开启后新标签页工具栏显示「小组件」入口，用于打开插件的整页面板；本页不再内置任何小组件模块。</p>" +
      "<div class='wgt-ext-state' id='" + STATE_ID + "' data-state='" + stateKey() + "'>" + stateHtml() + "</div>";
  }

  /* ---- 就地同步 DOM（不重建整个面板，避免打断滚动与焦点） ---- */
  function syncDom(){
    var sw = document.getElementById(SW_ID);
    if (sw) {
      var dis = (!st.supported || !st.installed || busy);
      if (st.enabled) sw.classList.add('on'); else sw.classList.remove('on');
      if (dis) sw.classList.add('is-disabled'); else sw.classList.remove('is-disabled');
      sw.setAttribute('aria-checked', st.enabled ? 'true' : 'false');
    }
    var box = document.getElementById(STATE_ID);
    if (box) {
      box.setAttribute('data-state', stateKey());
      box.innerHTML = stateHtml();
    }
    try { if (window.Binix && window.Binix.ui && window.Binix.ui.secRefresh) window.Binix.ui.secRefresh(); } catch (e) {}
    syncEntry();
  }
  /* 分区标题右侧摘要用词（由 ui.js 的 secSumTexts 调用） */
  function sumText(){
    var k = stateKey();
    if (k === 'unsupported') return '需扩展环境';
    if (k === 'pending') return '检测中';
    if (k === 'missing') return '未安装';
    return st.enabled ? '开' : '关';
  }

  /* ---- 事件绑定：抽屉内的开关与按钮（委托在 #drawerBody 上，一次绑定） ---- */
  function toggleFromEvent(e){
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (!st.supported) { say('需以扩展方式加载本页才能管理小组件插件'); return; }
    if (!st.installed) { say('未检测到小组件插件，请先按指引加载'); return; }
    setEnabled(!st.enabled);
  }
  function bind(){
    var body = document.getElementById('drawerBody');
    if (!body || body.__wgtExtBound) return;
    body.__wgtExtBound = true;
    body.addEventListener('click', function(e){
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#' + SW_ID)) { toggleFromEvent(e); return; }
      var act = t.closest('[data-wgtext]');
      if (!act) return;
      e.preventDefault(); e.stopPropagation();
      var v = act.getAttribute('data-wgtext');
      if (v === 'recheck') { say('正在重新检测…'); refresh().then(syncDom); }
      else if (v === 'open-panel') openPanel();
      else if (v === 'open-ext-page') openExtPage();
    });
    body.addEventListener('keydown', function(e){
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      var t = e.target;
      if (t && t.id === SW_ID) toggleFromEvent(e);
    });
  }

  /* ---- 扩展状态变化 → 面板即时跟随（双向同步） ---- */
  function bindMgmt(){
    var m = mgmt();
    if (!m) return;
    ['onEnabled', 'onDisabled', 'onInstalled', 'onUninstalled'].forEach(function(k){
      try {
        if (m[k] && typeof m[k].addListener === 'function') {
          m[k].addListener(function(){ refresh().then(syncDom); });
        }
      } catch (e) {}
    });
  }

  function boot(){
    bind();
    bindMgmt();
    refresh().then(syncDom);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* ---- 命名空间登记 ---- */
  window.Binix = window.Binix || {};
  window.Binix.wgtExt = {
    rowHtml: rowHtml,
    syncDom: syncDom,
    syncEntry: syncEntry,
    refresh: refresh,
    setEnabled: setEnabled,
    openPanel: openPanel,
    openExtPage: openExtPage,
    sumText: sumText,
    state: function(){ return { supported: st.supported, checked: st.checked, installed: st.installed, enabled: st.enabled, id: st.id, name: st.name, busy: busy }; },
    EXT_NAME: EXT_NAME,
    PANEL_PAGE: PANEL_PAGE
  };
})();
