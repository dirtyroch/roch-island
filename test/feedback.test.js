'use strict';
// Feedback submission: POST /api/feedback validation, rate limit, persistence, admin read.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createGameServer } = require('../server');
const { validate } = require('../lib/feedback');

async function boot(feedback = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ri-feedback-'));
  const logs = [];
  const srv = createGameServer({ botDelay: 1, feedback: Object.assign({ dataDir, log: (l) => logs.push(l), adminKey: '' , webhook: '' }, feedback) });
  await new Promise(r => srv.listen(0, r));
  const url = 'http://localhost:' + srv.server.address().port;
  const post = (body, headers = { 'x-forwarded-for': 'v-' + Math.random() }) => fetch(url + '/api/feedback', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers), body: typeof body === 'string' ? body : JSON.stringify(body) });
  const lines = () => { try { return fs.readFileSync(path.join(dataDir, 'feedback.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse); } catch { return []; } };
  return { srv, url, post, lines, logs, dataDir, done() { srv.close(); fs.rmSync(dataDir, { recursive: true, force: true }); } };
}

test('valid submission is stored as JSONL, logged to stdout, and keeps context', async () => {
  const t = await boot();
  try {
    const res = await t.post({ category: 'Bug', message: '  The dice <b>froze</b> after a 7  \n', name: ' Mike ', context: { roomCode: 'bcdf', screen: 'game', phase: 'play', step: 'main', viewport: '390x844', mode: 'classic' } }, { 'user-agent': 'TestPhone/1.0' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true); assert.equal(body.stored, true);
    const all = t.lines();
    assert.equal(all.length, 1);
    const e = all[0];
    assert.equal(e.id, body.id);
    assert.equal(e.category, 'bug');
    assert.equal(e.message, 'The dice <b>froze</b> after a 7');
    assert.equal(e.name, 'Mike');
    assert.equal(e.context.roomCode, 'BCDF');
    assert.equal(e.context.step, 'main');
    assert.equal(e.context.viewport, '390x844');
    assert.equal(e.userAgent, 'TestPhone/1.0');
    assert.ok(!Number.isNaN(Date.parse(e.timestamp)));
    const logged = t.logs.map(JSON.parse).find(l => l.type === 'feedback');
    assert.equal(logged.message, e.message);
  } finally { t.done(); }
});

test('no word filtering: any wording is accepted as written', async () => {
  const t = await boot();
  try {
    const msg = 'this damn robber is bullshit lol 🤬';
    assert.equal((await t.post({ category: 'other', message: msg })).status, 200);
    assert.equal(t.lines()[0].message, msg);
  } finally { t.done(); }
});

test('validation errors: empty message, bad category, too long, bad JSON', async () => {
  const t = await boot();
  try {
    let vi = 0;
    for (const bad of [{ category: 'bug', message: '   \n ' }, { category: 'bug' }, { category: 'spam', message: 'hi' }, { message: 'hi' }, { category: 'idea', message: 'x'.repeat(2001) }, []])
      { const r = await t.post(bad, { 'x-forwarded-for': 'val-' + (vi++) }); assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 40)); assert.equal((await r.json()).ok, false); }
    const j = await t.post('{not json', { 'x-forwarded-for': 'val-j' }); assert.equal(j.status, 400);
    assert.equal((await t.post({ category: 'idea', message: 'x'.repeat(20000) }, { 'x-forwarded-for': 'val-k' })).status, 413);
    assert.equal((await t.post({ category: 'idea', message: 'x'.repeat(2000) }, { 'x-forwarded-for': 'val-l' })).status, 200, 'exactly 2000 chars is allowed');
    assert.equal(t.lines().length, 1);
    assert.equal(validate({ category: 'idea', message: 'ok', context: { roomCode: '<x>' } }).value.context.roomCode, undefined);
  } finally { t.done(); }
});

test('rate limit: 6th submission from one IP within 10 minutes gets 429; other IPs unaffected', async () => {
  let clock = 1_000_000;
  const t = await boot({ now: () => clock });
  try {
    for (let i = 0; i < 5; i++) assert.equal((await t.post({ category: 'bug', message: 'n' + i }, { 'x-forwarded-for': '1.1.1.1' })).status, 200);
    const r = await t.post({ category: 'bug', message: 'spam' }, { 'x-forwarded-for': '1.1.1.1' });
    assert.equal(r.status, 429);
    assert.ok(Number(r.headers.get('retry-after')) > 0);
    assert.equal((await t.post({ category: 'bug', message: 'other ip' }, { 'x-forwarded-for': '2.2.2.2' })).status, 200);
    clock += 10 * 60 * 1000 + 1;
    assert.equal((await t.post({ category: 'bug', message: 'later' }, { 'x-forwarded-for': '1.1.1.1' })).status, 200);
    assert.equal(t.lines().length, 7);
  } finally { t.done(); }
});

test('admin read: hidden without FEEDBACK_ADMIN_KEY, needs the key when set', async () => {
  const off = await boot();
  try { assert.equal((await fetch(off.url + '/api/feedback')).status, 404); } finally { off.done(); }
  const t = await boot({ adminKey: 'sekret' });
  try {
    await t.post({ category: 'idea', message: 'add boats', name: 'Karinna' });
    assert.equal((await fetch(t.url + '/api/feedback')).status, 401);
    assert.equal((await fetch(t.url + '/api/feedback?key=wrong')).status, 401);
    const ok = await fetch(t.url + '/api/feedback', { headers: { 'x-feedback-key': 'sekret' } });
    assert.equal(ok.status, 200);
    const j = await ok.json();
    assert.equal(j.count, 1); assert.equal(j.feedback[0].message, 'add boats');
    const txt = await (await fetch(t.url + '/api/feedback?key=sekret&format=text')).text();
    assert.match(txt, /IDEA from Karinna\nadd boats/);
  } finally { t.done(); }
});

test('webhook: forwards when FEEDBACK_WEBHOOK_URL is set; a failing webhook still saves locally', async () => {
  const got = [];
  const http = require('http');
  const hook = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { got.push(JSON.parse(b)); res.statusCode = 500; res.end(); }); });
  await new Promise(r => hook.listen(0, r));
  const t = await boot({ webhook: 'http://localhost:' + hook.address().port + '/hook' });
  try {
    assert.equal((await t.post({ category: 'other', message: 'hello' })).status, 200);
    for (let i = 0; i < 50 && !got.length; i++) await new Promise(r => setTimeout(r, 20));
    assert.equal(got.length, 1); assert.equal(got[0].message, 'hello');
    assert.equal(t.lines().length, 1);
  } finally { t.done(); hook.close(); }
});

test('storage failure (unwritable dir) still accepts and logs the feedback', async () => {
  const t = await boot({ dataDir: '/proc/ri-feedback-nowhere' });
  try {
    const r = await t.post({ category: 'bug', message: 'still counted' });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).stored, false);
    assert.ok(t.logs.some(l => l.includes('still counted')));
  } finally { t.srv.close(); }
});

test('health check still works and the feedback UI files are served', async () => {
  const t = await boot();
  try {
    assert.equal((await (await fetch(t.url + '/healthz')).json()).ok, true);
    for (const f of ['/feedback.js', '/', '/sw.js']) assert.equal((await fetch(t.url + f)).status, 200, f);
    const html = await (await fetch(t.url + '/')).text();
    assert.match(html, /id="btn-feedback"/); assert.match(html, /id="btn-feedback2"/); assert.match(html, /\/feedback\.js/);
  } finally { t.done(); }
});
