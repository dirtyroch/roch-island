'use strict';
// In-game feedback for Roch Island: a small "Feedback" link on the home and lobby screens and a
// "Feedback" item in the in-game menu open this form. No account needed. Sends to POST /api/feedback.
(function () {
  const $ = (id) => document.getElementById(id);
  const MAX = 2000;
  const CATS = [['bug', 'Bug'], ['idea', '💡 Idea'], ['other', '💬 Other']];
  let cat = 'bug', state = 'idle', lastFocus = null, returnSheet = null;
  // Optional screenshot: { dataUrl, mime, bytes, name, previewUrl } once picked and (if needed) shrunk.
  let shot = null, shotBusy = false, shotSeq = 0;
  const SHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
  const SHOT_MAX_EDGE = 1600, SHOT_SMALL = 600 * 1024, SHOT_MAX_INPUT = 30 * 1024 * 1024;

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
      '<div class="fb-shot">' +
      '<input type="file" id="fb-file" class="fb-file" accept="image/png,image/jpeg,image/webp" tabindex="-1" aria-hidden="true">' +
      '<button type="button" class="fb-attach" id="fb-attach">Attach screenshot (optional)</button>' +
      '<div class="fb-shot-prev hidden" id="fb-shot-prev"><img id="fb-shot-img" alt="Screenshot preview"><div class="fb-shot-meta"><b id="fb-shot-name"></b><small id="fb-shot-size"></small></div>' +
      '<button type="button" class="fb-shot-rm" id="fb-shot-rm" aria-label="Remove screenshot">Remove</button></div>' +
      '<small class="fb-shot-hint">Or paste an image here (Ctrl/Cmd+V).</small>' +
      '</div>' +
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
    $('fb-attach').onclick = () => $('fb-file').click();
    $('fb-file').addEventListener('change', () => { const f = $('fb-file').files && $('fb-file').files[0]; $('fb-file').value = ''; if (f) attach(f); });
    $('fb-shot-rm').onclick = () => { clearShot(); $('fb-attach').focus(); };
    m.addEventListener('paste', (e) => {
      const items = (e.clipboardData && e.clipboardData.items) || [];
      for (const it of items) if (it.kind === 'file' && /^image\//.test(it.type)) { const f = it.getAsFile(); if (f) { e.preventDefault(); attach(f); } return; }
    });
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
  function reset() { $('fb-msg').value = ''; updateCount(); status(''); setCat('bug'); clearShot(); }
  function showForm() { $('fb-form').classList.remove('hidden'); $('fb-done').classList.add('hidden'); }

  const fmtSize = (n) => n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  function clearShot() {
    shotSeq++;
    if (shot && shot.previewUrl) { try { URL.revokeObjectURL(shot.previewUrl); } catch { /* ignore */ } }
    shot = null; shotBusy = false;
    const prev = $('fb-shot-prev'); if (prev) prev.classList.add('hidden');
    const img = $('fb-shot-img'); if (img) img.removeAttribute('src');
    const att = $('fb-attach'); if (att) { att.classList.remove('hidden'); att.disabled = false; att.textContent = 'Attach screenshot (optional)'; }
  }
  function showShot() {
    $('fb-shot-img').src = shot.previewUrl;
    $('fb-shot-name').textContent = shot.name;
    $('fb-shot-size').textContent = fmtSize(shot.bytes);
    $('fb-shot-prev').classList.remove('hidden');
    $('fb-attach').classList.add('hidden');
  }
  const readAsDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('read')); r.readAsDataURL(blob); });
  async function decode(file) {
    if (window.createImageBitmap) { try { return await createImageBitmap(file); } catch { /* fall through */ } }
    const url = URL.createObjectURL(file);
    try { return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('decode')); i.src = url; }); }
    finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const canvasBlob = (c, type, q) => new Promise((res) => c.toBlob(res, type, q));
  // Shrink big screenshots (max 1600px on the longest edge). Small PNG/WebP files are kept as-is; otherwise JPEG ~0.82.
  async function compress(file, type) {
    const img = await decode(file);
    const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
    if (!w || !h) throw new Error('decode');
    const scale = Math.min(1, SHOT_MAX_EDGE / Math.max(w, h));
    if (scale === 1 && file.size <= SHOT_SMALL) { if (img.close) img.close(); return { blob: file, mime: type }; }
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // flatten transparency for JPEG
    g.drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    let blob = await canvasBlob(c, 'image/jpeg', 0.82), mime = 'image/jpeg';
    if (!blob || blob.type !== 'image/jpeg') { blob = await canvasBlob(c, 'image/png'); mime = 'image/png'; } // very old browsers
    if (blob && blob.size > 1.5 * 1024 * 1024 && mime === 'image/jpeg') { const b2 = await canvasBlob(c, 'image/jpeg', 0.7); if (b2) blob = b2; }
    if (!blob) throw new Error('encode');
    // Keep the original if re-encoding made it bigger and it was already within limits.
    if (scale === 1 && blob.size >= file.size && file.size <= 1.5 * 1024 * 1024) return { blob: file, mime: type };
    return { blob, mime };
  }
  async function attach(file) {
    const seq = ++shotSeq;
    status('');
    let type = String(file.type || '').toLowerCase();
    if (type === 'image/jpg') type = 'image/jpeg';
    if (!type) { const ext = (/\.([a-z0-9]+)$/i.exec(file.name || '') || [])[1]; type = ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' })[(ext || '').toLowerCase()] || ''; }
    if (!SHOT_TYPES.includes(type)) { status('Please choose a PNG, JPEG or WebP image.', true); return; }
    if (file.size > SHOT_MAX_INPUT) { status('That image is too large. Please choose a screenshot under 30 MB.', true); return; }
    shotBusy = true;
    const att = $('fb-attach'); att.disabled = true; att.textContent = 'Preparing screenshot…';
    try {
      const out = await compress(file, type);
      if (out.blob.size > 2 * 1024 * 1024) throw new Error('big');
      const dataUrl = await readAsDataUrl(out.blob);
      if (seq !== shotSeq) return; // removed or replaced meanwhile
      if (shot && shot.previewUrl) { try { URL.revokeObjectURL(shot.previewUrl); } catch { /* ignore */ } }
      const base = String(file.name || 'screenshot').replace(/\.[a-z0-9]+$/i, '') || 'screenshot';
      shot = { dataUrl: dataUrl.replace(/^data:[^;,]*;/, 'data:' + out.mime + ';'), mime: out.mime, bytes: out.blob.size, name: (base + '.' + ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' })[out.mime]).slice(0, 80), previewUrl: URL.createObjectURL(out.blob) };
      showShot();
    } catch (e) {
      if (seq !== shotSeq) return;
      status(e && e.message === 'big' ? 'That screenshot is still too large after shrinking. Please try a smaller image.' : 'Could not read that image. Please choose a PNG, JPEG or WebP screenshot.', true);
    } finally {
      if (seq === shotSeq) { shotBusy = false; att.disabled = false; att.textContent = 'Attach screenshot (optional)'; }
    }
  }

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
    if (shotBusy) { status('Still preparing your screenshot, one moment…', true); return; }
    state = 'sending';
    const btn = $('fb-send'); btn.disabled = true; btn.textContent = 'Sending…'; status('');
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ category: cat, message, name: $('fb-name').value.trim() || undefined, context: context(), screenshot: shot ? { dataUrl: shot.dataUrl, filename: shot.name } : undefined }),
      });
      let data = {}; try { data = await res.json(); } catch { data = {}; }
      if (!res.ok || !data.ok) throw new Error(data.error || (res.status === 429 ? 'Too much feedback from this device. Please try again in a few minutes.' : 'Could not send feedback. Please try again.'));
      state = 'sent';
      clearShot();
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
