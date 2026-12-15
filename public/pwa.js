/* Roch Island app (PWA) bits: service worker + update toast, "Install app" button, iOS install hint,
   and an offline notice. Everything here is optional: if anything fails, the normal game is untouched. */
(function () {
  'use strict';
  var DISMISS_KEY = 'ri-install-dismissed';
  var standalone = function () {
    try { return (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches)) || navigator.standalone === true; } catch (e) { return false; }
  };
  var isIOS = function () {
    var ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };

  // ---- update toast ----
  var refreshing = false, userTappedUpdate = false;
  function showUpdateToast(worker) {
    if (document.getElementById('pwa-update')) return;
    var t = document.createElement('div');
    t.id = 'pwa-update'; t.className = 'pwa-update'; t.setAttribute('role', 'status');
    t.innerHTML = '<span>New version available, tap to refresh</span><button type="button" class="pwa-update-x" aria-label="Dismiss">✕</button>';
    t.addEventListener('click', function (e) {
      if (e.target.classList.contains('pwa-update-x')) { t.remove(); return; }
      userTappedUpdate = true;
      if (worker) worker.postMessage('skip-waiting'); else location.reload();
    });
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('show'); });
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (refreshing || !userTappedUpdate) return;
      refreshing = true; location.reload();
    });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').then(function (reg) {
        if (reg.waiting && navigator.serviceWorker.controller) showUpdateToast(reg.waiting);
        reg.addEventListener('updatefound', function () {
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', function () {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdateToast(nw);
          });
        });
        // Look for a new version when the app comes back to the front (home-screen apps stay open a long time).
        document.addEventListener('visibilitychange', function () { if (!document.hidden) reg.update().catch(function () {}); });
      }).catch(function () { /* offline or unsupported: game still works */ });
    });
  }

  // ---- install button ----
  var deferredPrompt = null;
  function installEls() { return Array.prototype.slice.call(document.querySelectorAll('.pwa-install')); }
  function canOffer() {
    if (standalone() || store.get(DISMISS_KEY) === '1') return false;
    return isIOS() || !!deferredPrompt;
  }
  function refreshInstall() { var show = canOffer(); installEls().forEach(function (el) { el.classList.toggle('hidden', !show); }); }

  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; refreshInstall(); });
  window.addEventListener('appinstalled', function () { deferredPrompt = null; store.set(DISMISS_KEY, '1'); refreshInstall(); hideHint(); });

  function hideHint() { var h = document.getElementById('pwa-ios-hint'); if (h) h.remove(); }
  function showIOSHint() {
    hideHint();
    var h = document.createElement('div');
    h.id = 'pwa-ios-hint'; h.className = 'pwa-ios-hint'; h.setAttribute('role', 'dialog'); h.setAttribute('aria-label', 'Install Roch Island');
    h.innerHTML = '<div class="pwa-ios-card"><img src="/icons/apple-touch-icon.png" alt="" width="56" height="56">' +
      '<b>Install Roch Island</b><p>Tap <span class="pwa-share" aria-label="Share">Share</span> <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4" fill="none" stroke="#0a6cff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 10H5v11h14V10h-1" fill="none" stroke="#0a6cff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> then <b>Add to Home Screen</b>.</p>' +
      '<button type="button" class="primary">Got it</button></div>';
    h.addEventListener('click', function (e) { if (e.target === h || e.target.tagName === 'BUTTON') hideHint(); });
    document.body.appendChild(h);
  }

  function onInstallClick() {
    if (isIOS()) { showIOSHint(); return; }
    if (deferredPrompt) {
      var p = deferredPrompt; deferredPrompt = null;
      p.prompt();
      Promise.resolve(p.userChoice).then(function (c) { if (c && c.outcome === 'dismissed') { /* keep offering later */ } refreshInstall(); }).catch(function () {});
      refreshInstall();
    } else if (isIOS()) showIOSHint();
  }
  function onDismiss(e) { e.stopPropagation(); store.set(DISMISS_KEY, '1'); refreshInstall(); }

  function addButtons() {
    [['lobby', '.lobby-card', '#btn-leave'], ['home', '.home-card', '#btn-rules']].forEach(function (spec) {
      var card = document.querySelector(spec[1]);
      if (!card || card.querySelector('.pwa-install')) return;
      var row = document.createElement('div');
      row.className = 'pwa-install hidden';
      row.innerHTML = '<button type="button" class="pwa-install-btn">Install app</button><button type="button" class="pwa-install-x" aria-label="Don\'t show the install button">✕</button>';
      row.querySelector('.pwa-install-btn').addEventListener('click', onInstallClick);
      row.querySelector('.pwa-install-x').addEventListener('click', onDismiss);
      var anchor = card.querySelector(spec[2]);
      if (anchor && anchor.parentNode === card) card.insertBefore(row, anchor.nextSibling); else card.appendChild(row);
    });
    refreshInstall();
  }

  // ---- offline notice (while the page is open) ----
  var offEl = null;
  function syncOnline() {
    if (navigator.onLine === false) {
      if (!offEl) {
        offEl = document.createElement('div');
        offEl.className = 'pwa-offline'; offEl.setAttribute('role', 'status');
        offEl.textContent = 'No internet. We\'ll reconnect when you\'re back online.';
        document.body.appendChild(offEl);
      }
    } else if (offEl) { offEl.remove(); offEl = null; }
  }
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);

  function init() { addButtons(); syncOnline(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
