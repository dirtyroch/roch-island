'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('trade offers use a centered modal, with no invented counter-offer', () => {
  const html = read('public/index.html');
  const app = read('public/app.js');
  const css = read('public/style.css');
  const engine = read('lib/engine.js');
  assert.ok(html.includes('id="trade-modal"') && html.includes('id="trade-chip"') && html.includes('id="trade-modal-bg"'));
  assert.ok(app.includes('dismissTradeModal') && app.includes('isTradeModalOpen'));
  assert.ok(app.includes("e.key === 'Enter'") && app.includes("e.key === 'Escape'"));
  assert.ok(app.includes('Offer waiting') && app.includes('Waiting for answers'));
  assert.ok(app.includes('tb-yes') && app.includes('tb-no') && app.includes('tb-cancel'));
  assert.ok(!/counter/i.test(app) || !app.includes('Counter'), 'do not invent a Counter button');
  assert.ok(!/counterTrade/.test(engine), 'engine has no counter-offer action');
  assert.ok(css.includes('.trade-modal') && css.includes('tradePop') && css.includes('tradeRemind'));
  assert.ok(css.includes('prefers-reduced-motion') && /prefers-reduced-motion[\s\S]*trade-modal/.test(css));
  assert.ok(app.includes('A.mark(r, 32)'), 'offer uses SVG resource marks');
  assert.ok(app.includes("act({ type: 'respondTrade'") && app.includes("act({ type: 'confirmTrade'"));
  assert.ok(app.includes('cantAfford') && app.includes('Declined (can’t afford)'));
  assert.ok(app.includes('Auto-declined: you don’t have') && app.includes('No one took the trade.'));
});
