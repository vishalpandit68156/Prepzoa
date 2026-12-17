// Prepzoa account helpers (shared by signup, login and dashboard pages).
// The publishable key is safe to expose: row-level security protects every user's data.
window.PZ = (function () {
  var SUPABASE_URL = 'https://szumxmgeiozuonxqqnav.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_wgWPhqk8MpvOdq5gEyuS3w_m5pfRrJb';
  var BUCKET = 'prepzoa-portfolios';
  var MAX_PDF = 10 * 1024 * 1024;
  var DOWNLOADS = 'https://github.com/vishalpandit68156/Prepzoa/releases/latest/download/';

  var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  function page(name) { return new URL(name, location.href).href; }

  function msg(el, text, kind) {
    if (!el) return;
    if (!text) { el.hidden = true; return; }
    el.className = 'pz-msg ' + (kind || 'err');
    el.textContent = text;
    el.hidden = false;
  }

  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="pz-spin"></span> ' + (label || 'Please wait…'); }
    else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
  }

  function friendly(err) {
    var m = (err && (err.message || err.error_description || err)) + '';
    if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
    if (/email not confirmed/i.test(m)) return 'Please confirm your email first. Check your inbox for the link we sent.';
    if (/already registered|already exists/i.test(m)) return 'An account with this email already exists. Log in instead.';
    if (/password should be at least/i.test(m)) return 'Password must be at least 8 characters.';
    if (/rate limit|too many/i.test(m)) return 'Too many attempts. Please wait a minute and try again.';
    if (/failed to fetch|network/i.test(m)) return 'Network error. Check your internet connection and try again.';
    return m;
  }

  function checkPdf(file) {
    if (!file) return 'Please choose your portfolio PDF.';
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return 'Portfolio must be a PDF file.';
    if (file.size > MAX_PDF) return 'PDF is too large. Maximum size is 10 MB.';
    return '';
  }

  async function uploadPortfolio(userId, file) {
    var path = userId + '/portfolio.pdf';
    var up = await sb.storage.from(BUCKET).upload(path, file, { upsert: true, contentType: 'application/pdf' });
    if (up.error) throw up.error;
    var upd = await sb.from('prepzoa_profiles').update({ portfolio_path: path }).eq('id', userId);
    if (upd.error) throw upd.error;
    return path;
  }

  // Keep the PDF in this browser until the user confirms their email and logs in.
  var idb = {
    open: function () {
      return new Promise(function (res, rej) {
        var r = indexedDB.open('prepzoa', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('pending'); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
    },
    run: function (mode, fn) {
      return idb.open().then(function (db) {
        return new Promise(function (res, rej) {
          var tx = db.transaction('pending', mode); var req = fn(tx.objectStore('pending'));
          tx.oncomplete = function () { res(req && req.result); }; tx.onerror = function () { rej(tx.error); };
        });
      });
    },
    put: function (key, val) { return idb.run('readwrite', function (s) { return s.put(val, key); }); },
    get: function (key) { return idb.run('readonly', function (s) { return s.get(key); }); },
    del: function (key) { return idb.run('readwrite', function (s) { return s.delete(key); }); }
  };

  function eyes() {
    document.querySelectorAll('.pz-eye').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = b.parentNode.querySelector('input');
        var show = i.type === 'password';
        i.type = show ? 'text' : 'password';
        b.textContent = show ? 'Hide' : 'Show';
      });
    });
  }

  return {
    sb: sb, page: page, msg: msg, busy: busy, friendly: friendly, checkPdf: checkPdf,
    uploadPortfolio: uploadPortfolio, idb: idb, eyes: eyes, BUCKET: BUCKET, DOWNLOADS: DOWNLOADS
  };
})();
