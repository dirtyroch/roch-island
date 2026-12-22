'use strict';
// In-game feedback for Roch Island: a small "Feedback" link on the home and lobby screens and a
// "Feedback" item in the in-game menu open this form. No account needed. Sends to POST /api/feedback.
(function () {
  const $ = (id) => document.getElementById(id);
  const MAX = 2000;
  const CATS = [['bug', 'Bug'], ['idea', '💡 Idea'], ['other', '💬 Other']];
  let cat = 'bug', state = 'idle', lastFocus = null, returnSheet = null;

  function build() {
    if ($('fb-modal')) return;
    const bg = document.createElement('div');
    bg.id = 'fb-bg'; bg.className = 'fb-bg hidden';
    const m = document.createElement('div');
    m.id = 'fb-modal'; m.className = 'fb-modal hidden';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'fb-title');
    m.innerHTML =
      '<button type="button" class="sheet-x" id="fb-x" aria-label="Close feedback">✕</button>' +
      '<h3 id="fb-title">💬 Send feedback</h3>' +
      '<div id="fb-form">' +
      '<p class="note">Found a bug or have an idea? Tell us. No account needed.</p>' +
      '<div class="seg fb-cats" role="group" aria-label="Feedback type">' +
      CATS.map(([id, label]) => '<button type="button" class="seg-b" data-fb-cat="' + id + '" aria-pressed="false">' + label + '</button>').join('') +
      '</div>' +
      '<label class="field" for="fb-msg"><span>Your message</span><textarea id="fb-msg" maxlength="' + MAX + '" rows="5" placeholder="What happened, or what would make Roch Island better?"></textarea></label>' +
      '<div class="fb-count" id="fb-count" aria-live="off">0 / ' + MAX + '</div>' +
      '<label class="field" for="fb-name"><span>Your name (optional)</span><input id="fb-name" maxlength="24" autocomplete="nickname" placeholder="Name"></label>' +
      '<div class="fb-status" id="fb-status" role="status" aria-live="polite"></div>' +
      '<button type="button" class="big primary" id="fb-send">Send feedback</button>' +
      '</div>' +
      '<div id="fb-done" class="fb-done hidden"><div class="fb-done-ico" aria-hidden="true">✅</div><p><b>Thanks for the feedback!</b></p><p class="note">It helps make Roch Island better.</p>' +
      '<button type="button" class="big primary" id="fb-close">Close</button><button type="button" class="big" id="fb-again">Send more feedback</button></div>';
    document.getElementById('app').append(bg, m);
    bg.onclick = close;
    $('fb-x').onclick = close; $('fb-close').onclick = close;
    $('fb-again').onclick = () => { reset(); showForm(); $('fb-msg').focus(); };
    m.querySelectorAll('[data-fb-cat]').forEach(b => { b.onclick = () => setCat(b.dataset.fbCat); });
    $('fb-msg').addEventListener('input', () => { updateCount(); if (state === 'error' || $('fb-status').textContent) status(''); });
    $('fb-send').onclick = submit;
    // Keep game keyboard shortcuts (Space = roll, Enter = end turn, Esc handling) away while typing here.
    m.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      e.stopPropagation();
    });
  }

  function setCat(c) {
    cat = c;
    $('fb-modal').querySelectorAll('[data-fb-cat]').forEach(b => { const on = b.dataset.fbCat === cat; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  }
  function updateCount() { $('fb-count').textContent = $('fb-msg').value.length + ' / ' + MAX; }
  function status(text, bad) { const s = $('fb-status'); s.textContent = text || ''; s.classList.toggle('bad', !!bad); }
  function reset() { $('fb-msg').value = ''; updateCount(); status(''); setCat('bug'); }
  function showForm() { $('fb-form').classList.remove('hidden'); $('fb-done').classList.add('hidden'); }

  function savedName() {
    const el = $('name');
    if (el && el.value.trim()) return el.value.trim();
    try { return (localStorage.getItem('ri.name') || '').trim(); } catch { return ''; }
  }

  function context() {
    let c = {};
    try { if (typeof window.RochIslandFeedbackContext === 'function') c = window.RochIslandFeedbackContext() || {}; } catch { c = {}; }
    c.viewport = window.innerWidth + 'x' + window.innerHeight;
    try { c.standalone = !!(window.matchMedia && (matchMedia('(display-mode: standalone)').matches || navigator.standalone)); } catch { /* ignore */ }
    return c;
  }

  function open(opts) {
    build();
    opts = opts || {};
    lastFocus = document.activeElement;
    returnSheet = opts.fromMenu ? 'menu' : null;
    if (state !== 'sending') { if (state === 'sent') { reset(); showForm(); } state = 'idle'; }
    if (!$('fb-name').value) $('fb-name').value = savedName();
    setCat(cat); updateCount();
    $('fb-bg').classList.remove('hidden'); $('fb-modal').classList.remove('hidden');
    if (state !== 'sent') setTimeout(() => { try { $('fb-msg').focus({ preventScroll: true }); } catch { $('fb-msg').focus(); } }, 50);
  }

  function close() {
    if (!$('fb-modal') || $('fb-modal').classList.contains('hidden')) return;
    $('fb-modal').classList.add('hidden'); $('fb-bg').classList.add('hidden');
    if (state === 'sent') { reset(); showForm(); state = 'idle'; }
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) { try { lastFocus.focus({ preventScroll: true }); } catch { /* ignore */ } }
    returnSheet = null;
  }

  const isOpen = () => !!$('fb-modal') && !$('fb-modal').classList.contains('hidden');

  async function submit() {
    if (state === 'sending') return;
    const message = $('fb-msg').value.trim();
    if (!message) { status('Write a message first.', true); $('fb-msg').focus(); return; }
    state = 'sending';
    const btn = $('fb-send'); btn.disabled = true; btn.textContent = 'Sending…'; status('');
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ category: cat, message, name: $('fb-name').value.trim() || undefined, context: context() }),
      });
      let data = {}; try { data = await res.json(); } catch { data = {}; }
      if (!res.ok || !data.ok) throw new Error(data.error || (res.status === 429 ? 'Too much feedback from this device. Please try again in a few minutes.' : 'Could not send feedback. Please try again.'));
      state = 'sent';
      $('fb-form').classList.add('hidden'); $('fb-done').classList.remove('hidden');
      $('fb-close').focus();
    } catch (e) {
      state = 'error';
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      status(offline ? 'You seem to be offline. Your message is still here; try again when you’re back online.' : (e && e.message) || 'Could not send feedback. Please try again.', true);
    } finally {
      btn.disabled = false; btn.textContent = state === 'error' ? 'Try again' : 'Send feedback';
    }
  }

  function init() {
    build();
    ['btn-feedback', 'btn-feedback2'].forEach(id => { const b = $(id); if (b) b.onclick = () => open(); });
    // The in-game menu is re-rendered by app.js, so catch its Feedback button with delegation.
    document.addEventListener('click', (e) => {
      const b = e.target && e.target.closest && e.target.closest('#mn-feedback');
      if (!b) return;
      const sx = $('sx'); if (sx) sx.click(); // close the menu sheet first
      open({ fromMenu: true });
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); close(); } }, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.RochFeedback = { open, close, isOpen };
})();
