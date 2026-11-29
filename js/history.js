/* BinixOvO Tab · js/history.js —— 历史磁贴视图（V1.3.0）
 * 职责：点击左侧栏「历史」后，把磁贴区域整体切换为历史视图，按「年 → 月 → 日」三级折叠、
 *       日下再按「早上 / 中午 / 晚上」分段展示浏览历史（V1.3.3 起点开某一天即一次性展示该日
 *       三个时段的全部条目，时段本身不可折叠）；关闭后恢复常规分类布局。
 * 数据源：chrome.history.search 为主（最近 400 天），无 chrome.history（或查询失败）时用扩展自身记录的
 *         点击数据（binixovo.tab.zen.clicks.v1）兜底，保证任何环境都有内容可看。
 * 约束：本视图不支持自由排版与拖拽排序——不绑定任何拖拽事件、不读写 views / 布局存储；
 *       分组一律按浏览器本地时区；单次渲染限制条目数并做内存缓存与防抖，避免拖慢首屏。
 * 依赖：core.js / tiles.js（renderGrid，用于关闭时恢复常规布局）；对外暴露 window.Binix.history。 */
(function(){
  'use strict';

  var CLICK_KEY = 'binixovo.tab.zen.clicks.v1';   /* 与 app.js 的 ZEN_CLICK_KEY 同一个键，只读不写 */
  var SPAN_DAYS = 400;        /* 历史查询回看天数：覆盖「最近一年」再留一个月缓冲 */
  var RAW_MAX = 800;          /* 单次向 chrome.history 请求的最大条数 */
  var SHOW_MAX = 800;         /* 单次渲染的条目总上限 */
  var SEG_MAX = 120;          /* 单个「时段」最多渲染的磁贴数，超出提示折叠 */
  var CACHE_MS = 5 * 60 * 1000;  /* 内存缓存有效期 */
  var QUIET_MS = 1600;        /* 历史接口迟迟不回调时，先用本地兜底数据出图 */
  var DUP_MS = 220;           /* 入口点击防抖 */

  var SEG_NAME = ['早上', '中午', '晚上'];
  var SEG_RANGE = ['05:00–10:59', '11:00–13:59', '14:00–次日 04:59'];
  var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  var mem = [];               /* 缓存数据：[{url, title, ts}]，按时间降序 */
  var memAt = 0;
  var memSrc = '';
  var seq = 0;
  var on = false;
  var lastClick = 0;
  var segMap = Object.create(null);

  function $(id){ return document.getElementById(id); }
  function apiOn(){
    try { return !!(window.chrome && chrome.history && typeof chrome.history.search === 'function'); } catch (e) { return false; }
  }
  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function pad2(n){ return (n < 10 ? '0' : '') + n; }
  function hhmm(ts){
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '--:--';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function hostOf(u){
    try {
      var a = document.createElement('a');
      a.href = u;
      var h = a.hostname || '';
      return h.replace(/^www\./, '');
    } catch (e) { return ''; }
  }
  function letterOf(s){
    var t = String(s == null ? '' : s).trim();
    if (!t) return '·';
    var c = t.charAt(0);
    return /[a-z]/.test(c) ? c.toUpperCase() : c;
  }
  /* 时段划分：早上 05–10 / 中午 11–13 / 晚上 14–次日 04，全按浏览器本地时区取值 */
  function segOf(d){
    var h = d.getHours();
    if (h >= 5 && h < 11) return 0;
    if (h >= 11 && h < 14) return 1;
    return 2;
  }
  function icoOf(u){
    try {
      if (window.chrome && chrome.runtime && chrome.runtime.getURL){
        return chrome.runtime.getURL('/_favicon/?pageUrl=' + encodeURIComponent(u) + '&size=32');
      }
    } catch (e) {}
    return '';
  }

  /* ---------- 数据源 ---------- */
  function fromClicks(){
    var out = [];
    try {
      var raw = localStorage.getItem(CLICK_KEY);
      if (!raw) return out;
      var map = JSON.parse(raw);
      if (!map || typeof map !== 'object') return out;
      var keys = Object.keys(map);
      for (var i = 0; i < keys.length; i++){
        var r = map[keys[i]];
        if (!r || typeof r !== 'object' || !r.url) continue;
        if (!/^(https?|ftp|file):/i.test(r.url)) continue;
        out.push({ url: r.url, title: r.title || '', ts: r.t || r.ts || 0 });
      }
    } catch (e) {}
    return out;
  }
  function norm(arr){
    var out = [], seen = Object.create(null);
    for (var i = 0; i < arr.length; i++){
      var it = arr[i];
      if (!it || !it.url) continue;
      if (!/^(https?|ftp|file):/i.test(it.url)) continue;
      if (seen[it.url]) continue;
      seen[it.url] = 1;
      out.push({
        url: it.url,
        title: String(it.title || '').slice(0, 120),
        ts: it.lastVisitTime || it.ts || 0
      });
    }
    out.sort(function(a, b){ return b.ts - a.ts; });
    return out.slice(0, SHOW_MAX);
  }

  /* 读取历史：先看缓存 → 走 chrome.history → 失败/不可用回落本地点击记录；接口过慢时先出兜底数据 */
  function load(cb){
    var now = Date.now();
    if (mem.length && now - memAt < CACHE_MS){ cb(mem, memSrc, true); return; }

    var my = ++seq;
    var done = false;
    var soft = false;

    function finishSoft(){
      if (done || soft) return;
      soft = true;
      var fb = norm(fromClicks());
      if (my === seq) cb(fb, 'local', false);
    }
    var timer = setTimeout(finishSoft, QUIET_MS);

    function finish(list, src){
      if (done) return;
      done = true;
      clearTimeout(timer);
      mem = list;
      memAt = Date.now();
      memSrc = src;
      if (my !== seq) return;
      cb(list, src, false);
    }

    if (!apiOn()){ finish(norm(fromClicks()), 'local'); return; }
    try {
      chrome.history.search({ text: '', startTime: now - SPAN_DAYS * 86400000, maxResults: RAW_MAX }, function(items){
        var err = null;
        try { err = chrome.runtime && chrome.runtime.lastError; } catch (e) {}
        if (err){ finish(norm(fromClicks()), 'local'); return; }
        var list = norm(items || []);
        if (!list.length) finish(norm(fromClicks()), 'local');
        else finish(list, 'history');
      });
    } catch (e) {
      finish(norm(fromClicks()), 'local');
    }
  }

  /* ---------- 分组（年 → 月 → 日 → 时段） ---------- */
  function group(list){
    var years = [], yMap = Object.create(null);
    for (var i = 0; i < list.length; i++){
      var it = list[i];
      var d = new Date(it.ts);
      if (isNaN(d.getTime())) continue;
      var y = d.getFullYear(), m = d.getMonth() + 1, dd = d.getDate();
      var yk = String(y);
      var Y = yMap[yk];
      if (!Y){ Y = { y: y, n: 0, ms: [], mMap: Object.create(null) }; yMap[yk] = Y; years.push(Y); }
      var mk = yk + '-' + m;
      var M = Y.mMap[mk];
      if (!M){ M = { m: m, n: 0, ds: [], dMap: Object.create(null) }; Y.mMap[mk] = M; Y.ms.push(M); }
      var dk = mk + '-' + dd;
      var D = M.dMap[dk];
      if (!D){ D = { d: dd, w: d.getDay(), n: 0, segs: [[], [], []] }; M.dMap[dk] = D; M.ds.push(D); }
      D.segs[segOf(d)].push(it);
      D.n++; M.n++; Y.n++;
    }
    return years;
  }

  function tileHTML(it){
    var title = it.title || hostOf(it.url) || it.url;
    var src = icoOf(it.url);
    var letter = letterOf(title);
    var h = '<a class="hist-tile" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer"'
      + ' title="' + esc(title + ' · ' + it.url) + '">';
    h += '<span class="hist-ico" data-l="' + esc(letter) + '">'
      + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async">' : '') + '</span>';
    h += '<span class="hist-name">' + esc(title) + '</span>';
    h += '<span class="hist-time">' + hhmm(it.ts) + '</span>';
    h += '</a>';
    return h;
  }

  function fillSeg(d){
    if (!d) return;
    var box = d.querySelector('.hist-items');
    if (!box || box.getAttribute('data-done') === '1') return;
    var items = d._items || [];
    var h = '', n = Math.min(items.length, SEG_MAX);
    for (var i = 0; i < n; i++) h += tileHTML(items[i]);
    if (items.length > n){
      h += '<div class="hist-more">该时段还有 ' + (items.length - n) + ' 条，已折叠（单时段上限 ' + SEG_MAX + ' 条）</div>';
    }
    box.innerHTML = h;
    box.setAttribute('data-done', '1');
  }

  /* V1.3.3：一次性填充某一天下的全部时段（时段标题保留，但恒为展开态，不做二级折叠） */
  function fillDay(d){
    if (!d) return;
    var list = d.querySelectorAll('.hist-s');
    for (var i = 0; i < list.length; i++){
      list[i].open = true;
      fillSeg(list[i]);
    }
  }

  function render(list, src){
    var tree = $('histTree'), empty = $('histEmpty');
    if (!tree) return;
    var shown = list.slice(0, SHOW_MAX);
    var cnt = $('histCount');
    if (cnt) cnt.textContent = shown.length ? shown.length + ' 条记录' : '';
    var sr = $('histSrc');
    if (sr) sr.textContent = src === 'history' ? '数据源：浏览器历史（chrome.history）' : '数据源：扩展本地点击记录';

    if (!shown.length){
      tree.innerHTML = '';
      if (empty){
        empty.hidden = false;
        var t = $('histEmptyTitle'), d = $('histEmptyDesc');
        if (t) t.textContent = apiOn() ? '最近没有可展示的历史记录' : '当前环境未提供浏览器历史接口';
        if (d){
          d.textContent = apiOn()
            ? '最近 ' + SPAN_DAYS + ' 天内没有历史访问记录。浏览一些网页后再打开这里。'
            : '未检测到 chrome.history，已改用扩展自身的点击记录兜底；在普通模式点击几个磁贴后这里就会有内容。';
        }
      }
      return;
    }
    if (empty) empty.hidden = true;

    var years = group(shown);
    if (!years.length){
      tree.innerHTML = '';
      if (empty) empty.hidden = false;
      return;
    }
    segMap = Object.create(null);
    var today = new Date();
    var h = '';
    for (var yi = 0; yi < years.length; yi++){
      var Y = years[yi];
      var yOpen = yi === 0;   /* 默认展开最近一年 */
      h += '<details class="hist-y"' + (yOpen ? ' open' : '') + '>';
      h += '<summary><span class="hist-arw"></span><span class="hist-lb">' + Y.y + ' 年</span>'
        + '<span class="hist-n">' + Y.n + ' 条</span></summary>';
      h += '<div class="hist-ms">';
      for (var mi = 0; mi < Y.ms.length; mi++){
        var M = Y.ms[mi];
        var mOpen = yOpen && mi === 0;   /* 默认展开该年最新月份（通常就是当前月） */
        h += '<details class="hist-m"' + (mOpen ? ' open' : '') + '>';
        h += '<summary><span class="hist-arw"></span><span class="hist-lb">' + M.m + ' 月</span>'
          + '<span class="hist-n">' + M.n + ' 条</span></summary>';
        h += '<div class="hist-ds">';
        for (var di = 0; di < M.ds.length; di++){
          var D = M.ds[di];
          var dOpen = mOpen && di === 0;   /* 默认展开最近一天，保证进入即有内容 */
          var isToday = (Y.y === today.getFullYear() && M.m === today.getMonth() + 1 && D.d === today.getDate());
          h += '<details class="hist-d"' + (dOpen ? ' open' : '') + '>';
          h += '<summary><span class="hist-arw"></span><span class="hist-lb">' + M.m + ' 月 ' + D.d + ' 日'
            + (isToday ? '（今天）' : '') + '</span><span class="hist-sub">' + WEEK[D.w] + '</span>'
            + '<span class="hist-n">' + D.n + ' 条</span></summary>';
          h += '<div class="hist-segs">';
          for (var si = 0; si < 3; si++){
            var arr = D.segs[si];
            if (!arr.length) continue;
            var k = Y.y + '-' + M.m + '-' + D.d + '-' + si;
            segMap[k] = arr;
            h += '<details class="hist-s" data-k="' + k + '" open>';   /* 时段恒展开，不可折叠 */
            h += '<summary><span class="hist-arw"></span><span class="hist-lb">' + SEG_NAME[si] + '</span>'
              + '<span class="hist-sub">' + SEG_RANGE[si] + '</span>'
              + '<span class="hist-n">' + arr.length + ' 条</span></summary>';
            h += '<div class="hist-items"></div>';
            h += '</details>';
          }
          h += '</div></details>';
        }
        h += '</div></details>';
      }
      h += '</div></details>';
    }
    tree.innerHTML = h;

    /* 数据不写进 DOM，挂在节点私有属性上，展开时惰性渲染磁贴 */
    var segs = tree.querySelectorAll('.hist-s');
    for (var i = 0; i < segs.length; i++){
      var key = segs[i].getAttribute('data-k');
      segs[i]._items = segMap[key] || [];
    }
    /* V1.3.3：日节点展开即一次性渲染该日早上/中午/晚上三个时段的全部条目；
     * 默认展开的日节点（最近一天）在首帧直接填充，折叠的日节点等点击时再填 */
    var days = tree.querySelectorAll('.hist-d');
    for (var j = 0; j < days.length; j++){
      if (days[j].open) fillDay(days[j]);
    }
    var sc = $('histScroll');
    if (sc) sc.scrollTop = 0;
  }

  /* ---------- 打开 / 关闭 ---------- */
  function show(){
    on = true;
    document.body.classList.add('hist-mode');
    var v = $('histView');
    if (v) v.hidden = false;
    var nav = $('sideHistory');
    if (nav) nav.setAttribute('aria-pressed', 'true');
    load(function(list, src){
      if (!on) return;
      render(list, src);
    });
  }
  function open(){
    if (on) return;
    var now = Date.now();
    if (now - lastClick < DUP_MS) return;
    lastClick = now;
    try { if (window.Binix.batch && window.Binix.batch.isActive()) window.Binix.batch.exit(); } catch (e) {}
    show();
  }
  function close(){
    if (!on) return;
    on = false;
    document.body.classList.remove('hist-mode');
    var v = $('histView');
    if (v) v.hidden = true;
    var nav = $('sideHistory');
    if (nav) nav.setAttribute('aria-pressed', 'false');
    /* 恢复常规布局：按当前激活分类重绘一次磁贴区（不写任何布局存储） */
    try {
      if (window.Binix.tiles && window.Binix.tiles.renderGrid) window.Binix.tiles.renderGrid({ animate: false });
    } catch (e) {}
  }
  function refresh(){
    mem = []; memAt = 0; memSrc = '';
    if (on) load(function(list, src){ if (on) render(list, src); });
  }

  function bind(){
    var nav = $('sideHistory');
    if (nav){
      nav.addEventListener('click', function(e){
        if (e && e.preventDefault) e.preventDefault();
        if (on) close(); else open();
      });
      nav.addEventListener('keydown', function(e){
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar'){ e.preventDefault(); if (on) close(); else open(); }
      });
    }
    var cl = $('histClose');
    if (cl) cl.addEventListener('click', function(){ close(); });
    var rf = $('histRefresh');
    if (rf) rf.addEventListener('click', function(){ refresh(); });

    var tree = $('histTree');
    if (tree){
      /* details 的 toggle 不冒泡，用捕获阶段委托，只在真正展开时惰性填充磁贴 */
      tree.addEventListener('toggle', function(e){
        var d = e.target;
        if (!d || !d.classList) return;
        /* 时段不可折叠：鼠标或键盘收起后立即回到展开态 */
        if (d.classList.contains('hist-s')){ if (!d.open) d.open = true; return; }
        /* V1.3.3：日节点展开 → 一次性把该日三个时段的标题与条目全部渲染并展开 */
        if (d.classList.contains('hist-d') && d.open) fillDay(d);
      }, true);
      /* 图标加载失败（含无 favicon 权限）时退回首字母徽章 */
      tree.addEventListener('error', function(e){
        var t = e.target;
        if (!t || t.tagName !== 'IMG') return;
        var p = t.parentNode;
        if (!p || !p.classList || !p.classList.contains('hist-ico')) return;
        p.classList.add('no-img');
        if (p.removeChild) p.removeChild(t);
      }, true);
    }

    /* 点左侧栏分类 / 批次即退出历史视图，避免两套视图同时高亮 */
    var cats = $('cats');
    if (cats) cats.addEventListener('click', function(){ if (on) close(); }, true);

    document.addEventListener('keydown', function(e){
      if (e.key === 'Escape' && on){
        var t = e.target;
        var tag = t && t.tagName ? String(t.tagName).toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || (t && t.isContentEditable)) return;
        close();
      }
    });

    /* 进入简洁模式时自动退出历史视图（简洁模式有自己的磁贴区） */
    if (window.MutationObserver){
      try {
        new MutationObserver(function(){
          if (!on) return;
          if (document.body.classList.contains('zen') || document.body.classList.contains('zen-lay')) close();
        }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      } catch (e) {}
    }
  }

  function init(){
    bind();
    var nav = $('sideHistory');
    if (nav && !nav.getAttribute('aria-pressed')) nav.setAttribute('aria-pressed', 'false');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.Binix = window.Binix || {};
  window.Binix.history = {
    init: init,
    open: open,
    close: close,
    refresh: refresh,
    isOn: function(){ return !!on; },
    group: function(list){ return group(list); },
    segOf: function(ts){ return segOf(new Date(ts)); },
    info: function(){
      return {
        on: !!on, api: apiOn(), span: SPAN_DAYS, raw: RAW_MAX, show: SHOW_MAX,
        segMax: SEG_MAX, cacheMs: CACHE_MS, quietMs: QUIET_MS,
        segNames: SEG_NAME.slice(), segRanges: SEG_RANGE.slice(), cached: mem.length
      };
    }
  };
})();
