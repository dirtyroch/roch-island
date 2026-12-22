'use strict';
// Player feedback for Roch Island: POST /api/feedback stores each submission as one JSON line
// (DATA_DIR/feedback.jsonl, default ./data) and prints it to stdout so it shows up in Render logs
// even when the free-tier disk is wiped. Optional FEEDBACK_WEBHOOK_URL forwards each submission.
// Optional FEEDBACK_ADMIN_KEY enables GET /api/feedback (header x-feedback-key or ?key=).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CATEGORIES = ['bug', 'idea', 'other'];
const MAX_MESSAGE = 2000;
const MAX_NAME = 24;
const RATE_MAX = 5;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // decoded screenshot limit
const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

// Strip control characters (keep newlines and tabs in the message) and trim. No word filtering.
function cleanText(s, keepLines) {
  const re = keepLines ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g;
  return String(s).replace(/\r\n?/g, '\n').replace(re, '').trim();
}
const shortStr = (v, n) => (v === undefined || v === null || v === '' || typeof v === 'object') ? undefined : cleanText(String(v), false).slice(0, n) || undefined;

function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Send a feedback form.' };
  const category = String(body.category || '').trim().toLowerCase();
  if (!CATEGORIES.includes(category)) return { error: 'Pick Bug, Idea or Other.' };
  if (typeof body.message !== 'string') return { error: 'Write a message first.' };
  const message = cleanText(body.message, true);
  if (!message) return { error: 'Write a message first.' };
  if (message.length > MAX_MESSAGE) return { error: 'Message is too long (max ' + MAX_MESSAGE + ' characters).' };
  const name = body.name === undefined || body.name === null ? '' : cleanText(String(body.name), false).slice(0, MAX_NAME);
  const c = body.context && typeof body.context === 'object' ? body.context : {};
  const roomCode = shortStr(c.roomCode, 4);
  const context = {
    roomCode: roomCode && /^[A-Z]{4}$/.test(roomCode.toUpperCase()) ? roomCode.toUpperCase() : undefined,
    screen: shortStr(c.screen, 12),
    phase: shortStr(c.phase, 20),
    step: shortStr(c.step, 24),
    mode: shortStr(c.mode, 20),
    viewport: shortStr(c.viewport, 20),
    standalone: typeof c.standalone === 'boolean' ? c.standalone : undefined,
  };
  for (const k of Object.keys(context)) if (context[k] === undefined) delete context[k];
  return { value: { category, message, name: name || undefined, context } };
}

// Optional screenshot: { dataUrl: 'data:image/png;base64,...' } or { mime, data } (raw base64).
// Checks the declared type against the file's magic bytes so renamed/spoofed files are rejected.
function sniffImage(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
function parseScreenshot(s) {
  if (s === undefined || s === null || s === '') return { value: null };
  if (typeof s !== 'object' || Array.isArray(s)) return { error: 'Could not read that screenshot.' };
  let mime = '', b64 = '';
  if (typeof s.dataUrl === 'string') {
    const m = /^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/\s]*={0,2})$/i.exec(s.dataUrl.trim());
    if (!m) return { error: 'Could not read that screenshot.' };
    mime = m[1].toLowerCase(); b64 = m[2];
  } else if (typeof s.data === 'string') {
    mime = String(s.mime || '').toLowerCase(); b64 = s.data;
  } else return { error: 'Could not read that screenshot.' };
  if (mime === 'image/jpg') mime = 'image/jpeg';
  if (!IMAGE_EXT[mime]) return { error: 'Screenshots must be a PNG, JPEG or WebP image.' };
  b64 = b64.replace(/\s+/g, '');
  if (!b64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return { error: 'Could not read that screenshot.' };
  if (b64.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4) return { error: 'That screenshot is too large (max 2 MB).' };
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) return { error: 'Could not read that screenshot.' };
  if (buf.length > MAX_IMAGE_BYTES) return { error: 'That screenshot is too large (max 2 MB).' };
  if (sniffImage(buf) !== mime) return { error: 'That file is not a valid PNG, JPEG or WebP image.' };
  const filename = shortStr(s.filename, 80);
  return { value: { buf, mime, ext: IMAGE_EXT[mime], filename: filename ? filename.replace(/[\\/]/g, '_') : undefined } };
}

function clientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.socket.remoteAddress || 'unknown';
}

function createFeedback(opts = {}) {
  const dataDir = opts.dataDir || process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const file = path.join(dataDir, 'feedback.jsonl');
  const imgDir = path.join(dataDir, 'feedback-images');
  const webhook = opts.webhook !== undefined ? opts.webhook : process.env.FEEDBACK_WEBHOOK_URL;
  const adminKey = opts.adminKey !== undefined ? opts.adminKey : process.env.FEEDBACK_ADMIN_KEY;
  const log = opts.log || ((line) => console.log(line));
  const now = opts.now || Date.now;
  const hits = new Map(); // ip -> timestamps in the window

  function limited(ip) {
    const t = now();
    const list = (hits.get(ip) || []).filter(x => t - x < RATE_WINDOW_MS);
    if (list.length >= RATE_MAX) { hits.set(ip, list); return Math.ceil((RATE_WINDOW_MS - (t - list[0])) / 1000); }
    list.push(t); hits.set(ip, list);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || t - v[v.length - 1] >= RATE_WINDOW_MS) hits.delete(k);
    return 0;
  }

  function persist(entry) {
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.appendFileSync(file, JSON.stringify(entry) + '\n'); return true; }
    catch (e) { log(JSON.stringify({ type: 'feedback-store-error', error: String(e && e.message || e) })); return false; }
  }

  function saveImage(id, shot) {
    try { fs.mkdirSync(imgDir, { recursive: true }); fs.writeFileSync(path.join(imgDir, id + '.' + shot.ext), shot.buf); return true; }
    catch (e) { log(JSON.stringify({ type: 'feedback-image-store-error', id, error: String(e && e.message || e) })); return false; }
  }

  function forward(entry) {
    if (!webhook || typeof fetch !== 'function') return;
    const payload = entry; // metadata only (screenshot id, mime, bytes, filename), never the image bytes
    fetch(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) })
      .then(r => { if (!r.ok) log(JSON.stringify({ type: 'feedback-webhook-error', status: r.status })); })
      .catch(e => log(JSON.stringify({ type: 'feedback-webhook-error', error: String(e && e.message || e) })));
  }

  function readAll() {
    let txt = '';
    try { txt = fs.readFileSync(file, 'utf8'); } catch { return []; }
    return txt.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  }

  function mount(app, express) {
    app.post('/api/feedback', express.json({ limit: '4mb' }), (req, res) => {
      const wait = limited(clientIp(req));
      if (wait) return res.status(429).set('Retry-After', String(wait)).json({ ok: false, error: 'Too much feedback from this device. Please try again in a few minutes.' });
      const v = validate(req.body);
      if (v.error) return res.status(400).json({ ok: false, error: v.error });
      const shot = parseScreenshot(req.body.screenshot);
      if (shot.error) return res.status(400).json({ ok: false, error: shot.error });
      const entry = Object.assign({
        id: crypto.randomBytes(6).toString('hex'),
        timestamp: new Date(now()).toISOString(),
      }, v.value, { userAgent: shortStr(req.headers['user-agent'], 300) });
      if (shot.value) {
        shot.value.saved = saveImage(entry.id, shot.value);
        entry.screenshot = { id: entry.id, mime: shot.value.mime, bytes: shot.value.buf.length, filename: shot.value.filename, stored: shot.value.saved };
        if (!entry.screenshot.filename) delete entry.screenshot.filename;
      }
      const stored = persist(entry);
      log(JSON.stringify(Object.assign({ type: 'feedback' }, entry))); // metadata only, never the image bytes
      forward(entry);
      res.json({ ok: true, id: entry.id, stored, screenshotStored: shot.value ? shot.value.saved : undefined });
    });
    // Bad JSON / too large bodies get a friendly JSON error instead of an HTML error page.
    app.use('/api/feedback', (err, _req, res, next) => {
      if (!err) return next();
      const big = err.type === 'entity.too.large';
      res.status(big ? 413 : 400).json({ ok: false, error: big ? 'That feedback (or screenshot) is too large.' : 'Could not read that feedback.' });
    });
    const keyOk = (req) => {
      if (!adminKey) return false;
      const a = Buffer.from(String(req.get('x-feedback-key') || req.query.key || '')), b = Buffer.from(String(adminKey));
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    };
    const imagePath = (e) => e.screenshot && e.screenshot.stored !== false ? '/api/feedback/image/' + e.screenshot.id + '.' + IMAGE_EXT[e.screenshot.mime] : null;

    // Saved screenshots: admin only. 404 (not 401) without a valid key so the route isn't advertised.
    app.get('/api/feedback/image/:file', (req, res) => {
      if (!keyOk(req)) return res.status(404).json({ ok: false, error: 'Not found' });
      const m = /^([a-f0-9]{12})(?:\.(png|jpg|webp))?$/.exec(String(req.params.file || ''));
      if (!m) return res.status(404).json({ ok: false, error: 'Not found' });
      for (const [mime, ext] of Object.entries(IMAGE_EXT)) {
        if (m[2] && m[2] !== ext) continue;
        const p = path.join(imgDir, m[1] + '.' + ext);
        if (fs.existsSync(p)) return res.type(mime).set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff').set('Content-Disposition', 'inline; filename="' + m[1] + '.' + ext + '"').sendFile(p);
      }
      res.status(404).json({ ok: false, error: 'Not found' });
    });

    app.get('/api/feedback', (req, res) => {
      if (!adminKey) return res.status(404).json({ ok: false, error: 'Not found' });
      if (!keyOk(req)) return res.status(401).json({ ok: false, error: 'Wrong key' });
      const key = String(req.get('x-feedback-key') || req.query.key || '');
      const all = readAll().map(e => { const u = imagePath(e); return u ? Object.assign({}, e, { screenshot: Object.assign({}, e.screenshot, { url: u + '?key=' + encodeURIComponent(key) }) }) : e; });
      if (req.query.format === 'text') {
        return res.type('text/plain').send(all.map(e => '[' + e.timestamp + '] ' + e.category.toUpperCase() + (e.name ? ' from ' + e.name : '') + (e.context && e.context.roomCode ? ' (room ' + e.context.roomCode + ')' : '') + '\n' + e.message + '\n' + (e.screenshot && e.screenshot.url ? 'Screenshot: ' + e.screenshot.url + '\n' : '')).join('\n') || 'No feedback yet.\n');
      }
      res.json({ ok: true, count: all.length, feedback: all });
    });
  }

  return { mount, file, readAll };
}

module.exports = { createFeedback, validate, parseScreenshot, sniffImage, MAX_IMAGE_BYTES, CATEGORIES, MAX_MESSAGE, RATE_MAX, RATE_WINDOW_MS };
