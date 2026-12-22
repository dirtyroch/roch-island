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

function clientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.socket.remoteAddress || 'unknown';
}

function createFeedback(opts = {}) {
  const dataDir = opts.dataDir || process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const file = path.join(dataDir, 'feedback.jsonl');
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

  function forward(entry) {
    if (!webhook || typeof fetch !== 'function') return;
    fetch(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entry), signal: AbortSignal.timeout(8000) })
      .then(r => { if (!r.ok) log(JSON.stringify({ type: 'feedback-webhook-error', status: r.status })); })
      .catch(e => log(JSON.stringify({ type: 'feedback-webhook-error', error: String(e && e.message || e) })));
  }

  function readAll() {
    let txt = '';
    try { txt = fs.readFileSync(file, 'utf8'); } catch { return []; }
    return txt.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  }

  function mount(app, express) {
    app.post('/api/feedback', express.json({ limit: '16kb' }), (req, res) => {
      const wait = limited(clientIp(req));
      if (wait) return res.status(429).set('Retry-After', String(wait)).json({ ok: false, error: 'Too much feedback from this device. Please try again in a few minutes.' });
      const v = validate(req.body);
      if (v.error) return res.status(400).json({ ok: false, error: v.error });
      const entry = Object.assign({
        id: crypto.randomBytes(6).toString('hex'),
        timestamp: new Date(now()).toISOString(),
      }, v.value, { userAgent: shortStr(req.headers['user-agent'], 300) });
      const stored = persist(entry);
      log(JSON.stringify(Object.assign({ type: 'feedback' }, entry)));
      forward(entry);
      res.json({ ok: true, id: entry.id, stored });
    });
    // Bad JSON / too large bodies get a friendly JSON error instead of an HTML error page.
    app.use('/api/feedback', (err, _req, res, next) => {
      if (!err) return next();
      const big = err.type === 'entity.too.large';
      res.status(big ? 413 : 400).json({ ok: false, error: big ? 'Feedback is too long.' : 'Could not read that feedback.' });
    });
    app.get('/api/feedback', (req, res) => {
      if (!adminKey) return res.status(404).json({ ok: false, error: 'Not found' });
      const key = String(req.get('x-feedback-key') || req.query.key || '');
      const a = Buffer.from(key), b = Buffer.from(String(adminKey));
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ ok: false, error: 'Wrong key' });
      const all = readAll();
      if (req.query.format === 'text') {
        return res.type('text/plain').send(all.map(e => '[' + e.timestamp + '] ' + e.category.toUpperCase() + (e.name ? ' from ' + e.name : '') + (e.context && e.context.roomCode ? ' (room ' + e.context.roomCode + ')' : '') + '\n' + e.message + '\n').join('\n') || 'No feedback yet.\n');
      }
      res.json({ ok: true, count: all.length, feedback: all });
    });
  }

  return { mount, file, readAll };
}

module.exports = { createFeedback, validate, CATEGORIES, MAX_MESSAGE, RATE_MAX, RATE_WINDOW_MS };
