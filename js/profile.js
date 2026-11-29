/* BinixOvO Tab · js/profile.js —— 职责：左上角头像区（头像 + 名字 + 品牌标签）与个人资料弹窗
 * 依赖：core.js, storage.js ｜ 暴露：window.Binix.profile ｜ 说明：传统 script 全局作用域共享（非 ES Module），可直接 file:// 双击运行
 *
 * 【移植来源】原版 Pro：
 *   index.html  <div class="avatar" id="sidebar-avatar" title="点击更换头像" role="button" tabindex="0" aria-label="更换头像">
 *                 <img id="rail-avatar-img" src="图标.jpg" alt="侧边栏头像"></div>
 *   style.css L32  .avatar{width:42px;height:42px;border-radius:50%;overflow:hidden;position:relative;
 *                   border:2px solid #D4AF37;background:rgba(255,255,255,0.1);font-size:20px;transition:.3s;cursor:pointer}
 *   style.css L33  .avatar:hover{border-color:#FFD700;transform:scale(1.1);
 *                   box-shadow:0 0 15px rgba(212,175,55,.6),0 0 30px rgba(255,215,0,.3)}
 *   style.css L34  .avatar img{width:100%;height:100%;object-fit:cover}
 *   style.css L35  .avatar::after{ 扫光（avatar-shimmer 3s ease-in-out infinite, delay 1s）}
 *   style.css L349 .modal-avatar-wrapper{80px 圆形 / 3px #D4AF37 / 扫光 delay 2s / hover 显示「更换头像」}
 *   script.js     点击 #sidebar-avatar → 打开个人资料弹窗；头像加载失败 → 回落占位
 * 精简版按用户确认的方案保留文字：头像左侧，右侧第一行为「名字」，第二行为「BinixOvO Tab」品牌标签。 */

(function(){
  'use strict';

  var DEFAULT_AVATAR = '图标.jpg';   /* 与原版 Pro 同一张本地图片，随工程一起分发，无需外链、离线可用 */
  var DEFAULT_NAME = 'CM_Binix';     /* 名字为空时自动显示的默认昵称（原版弹窗昵称占位即 CM_Binix） */
  var AVATAR_MAX = 256;              /* 上传头像统一压到 256px 内，dataURL 通常 < 40KB，localStorage 无压力 */
  var MAX_FILE_BYTES = 8 * 1024 * 1024;

  function $(sel, root){ return (root || document).querySelector(sel); }
  function storage(){ return window.Binix.storage; }
  function state(){ return storage().getState(); }
  function tip(msg){ if (window.Binix.toast) window.Binix.toast(msg); }

  /* 保证 state.profile 一定存在（旧数据/异常数据兜底） */
  function prof(){
    var s = state();
    if (!s.profile || typeof s.profile !== 'object') s.profile = { name: '', avatar: '' };
    if (typeof s.profile.name !== 'string') s.profile.name = '';
    if (typeof s.profile.avatar !== 'string') s.profile.avatar = '';
    return s.profile;
  }
  function avatarSrc(){ return prof().avatar || DEFAULT_AVATAR; }
  function displayName(){ return prof().name || DEFAULT_NAME; }

  /* ================= 渲染 ================= */
  function render(){
    var box = $('#sideAvatar');
    var img = $('#sideAvatarImg');
    var nameEl = $('#brandName');

    if (nameEl){ nameEl.textContent = displayName(); nameEl.title = displayName(); }

    if (box && img){
      var src = avatarSrc();
      box.classList.remove('broken');
      if (img.getAttribute('data-src') !== src){
        img.setAttribute('data-src', src);
        img.src = src;
      }
    }
    var mimg = $('#profAvatarImg');
    if (mimg) mimg.src = avatarSrc();

    var nm = $('#profName');
    if (nm && nm.getAttribute('data-dirty') !== '1') nm.value = displayName();
  }

  /* ================= 弹窗 ================= */
  function openModal(){
    var m = $('#profModal');
    if (!m) return;
    var nm = $('#profName');
    if (nm){ nm.value = displayName(); nm.removeAttribute('data-dirty'); }
    var mimg = $('#profAvatarImg');
    if (mimg) mimg.src = avatarSrc();
    m.classList.add('show');
    setTimeout(function(){ if (nm) nm.focus(); }, 80);
  }
  function closeModal(){
    var m = $('#profModal');
    if (m) m.classList.remove('show');
  }
  function isOpen(){
    var m = $('#profModal');
    return !!(m && m.classList.contains('show'));
  }

  /* ================= 保存 ================= */
  function save(){
    var nm = $('#profName');
    var name = nm ? String(nm.value || '').replace(/\s+/g, ' ').trim().slice(0, 24) : '';
    var p = prof();
    p.name = name;
    storage().save();
    render();
    closeModal();
    tip(name ? '昵称已保存：' + name : '已恢复默认昵称 ' + DEFAULT_NAME);
  }

  /* ================= 头像更换 ================= */
  function pickFile(){
    var f = $('#fileAvatar');
    if (!f) return;
    f.value = '';
    f.click();
  }
  function applyAvatar(url, quiet){
    var p = prof();
    p.avatar = url;
    storage().save();
    render();
    if (!quiet) tip(url ? '头像已更新' : '已恢复默认头像');
  }
  function resetAvatar(){
    applyAvatar('');
  }
  /* 等比缩放到 AVATAR_MAX 内，优先 webp（带透明、体积小），编码失败回落原 dataURL */
  function shrink(dataUrl, cb){
    var im = new Image();
    im.onload = function(){
      try {
        var iw = im.naturalWidth || im.width;
        var ih = im.naturalHeight || im.height;
        var scale = Math.min(1, AVATAR_MAX / Math.max(iw, ih));
        var w = Math.max(1, Math.round(iw * scale));
        var h = Math.max(1, Math.round(ih * scale));
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        var cx = cv.getContext('2d');
        if (cx){
          cx.imageSmoothingEnabled = true;
          cx.imageSmoothingQuality = 'high';
          cx.drawImage(im, 0, 0, w, h);
          var out = cv.toDataURL('image/webp', 0.92);
          if (/^data:image\/(webp|png)/.test(out)) return cb(out);
        }
      } catch (e) { /* 画布受限：直接用原图 */ }
      cb(dataUrl);
    };
    im.onerror = function(){ cb(dataUrl); };
    im.src = dataUrl;
  }
  function handleFile(file){
    if (!file) return;
    if (!/^image\//.test(file.type)) { tip('请选择图片文件'); return; }
    if (file.size > MAX_FILE_BYTES) { tip('图片过大（>8MB），请换一张'); return; }
    var fr = new FileReader();
    fr.onload = function(){ shrink(String(fr.result || ''), function(url){ applyAvatar(url); }); };
    fr.onerror = function(){ tip('图片读取失败'); };
    fr.readAsDataURL(file);
  }

  /* ================= 绑定 ================= */
  function bind(){
    var box = $('#sideAvatar');
    if (box){
      box.addEventListener('click', openModal);
      box.addEventListener('keydown', function(e){
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar'){ e.preventDefault(); openModal(); }
      });
    }
    var img = $('#sideAvatarImg');
    if (img){
      img.addEventListener('error', function(){ if (box) box.classList.add('broken'); });
      img.addEventListener('load', function(){ if (box) box.classList.remove('broken'); });
      if (img.complete && img.naturalWidth === 0 && box) box.classList.add('broken');
    }

    var wrap = $('#profAvatarWrap');
    if (wrap){
      wrap.addEventListener('click', pickFile);
      wrap.addEventListener('keydown', function(e){
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar'){ e.preventDefault(); pickFile(); }
      });
    }

    var file = $('#fileAvatar');
    if (file) file.addEventListener('change', function(){ handleFile(file.files && file.files[0]); });

    var nm = $('#profName');
    if (nm){
      nm.addEventListener('input', function(){ nm.setAttribute('data-dirty', '1'); });
      nm.addEventListener('keydown', function(e){ if (e.key === 'Enter'){ e.preventDefault(); save(); } });
    }

    var ok = $('#profSave'); if (ok) ok.addEventListener('click', save);
    var rs = $('#profReset'); if (rs) rs.addEventListener('click', resetAvatar);
    var cl = $('#profClose'); if (cl) cl.addEventListener('click', closeModal);

    var modal = $('#profModal');
    if (modal) modal.addEventListener('click', function(e){ if (e.target === modal) closeModal(); });

    document.addEventListener('keydown', function(e){
      if (e.key === 'Escape' && isOpen()){ e.stopPropagation(); closeModal(); }
    }, true);
  }

  function init(){
    try { render(); } catch (e) {}
    try { bind(); } catch (e) {}
  }

  window.Binix = window.Binix || {};
  window.Binix.profile = {
    init: init,
    render: render,
    open: openModal,
    close: closeModal,
    save: save,
    setAvatar: applyAvatar,
    resetAvatar: resetAvatar,
    name: displayName,
    src: avatarSrc,
    DEFAULT_AVATAR: DEFAULT_AVATAR,
    DEFAULT_NAME: DEFAULT_NAME
  };
})();
