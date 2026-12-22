'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { io: Client } = require('socket.io-client');
const E = require('../lib/engine');
const Chat = require('../lib/chat');
const AudioMap = require('../public/audio-map');
const { createGameServer } = require('../server');

const ROOT = path.join(__dirname, '..');

test('branding, OpenGraph/Twitter metadata, custom favicon.svg, and 1200x630 og-card.png', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert.ok(html.includes('<title>Roch Island — Build, Trade &amp; Settle (3–6 Players) · Roch Games</title>'));
  assert.match(html, /property="og:title"/);
  assert.ok(html.includes('property="og:image" content="/og-card.png"'));
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /id="btn-solo"/);
  assert.match(html, /id="lobby-advanced"/);
  assert.match(html, /id="btn-feedback"/);

  const fav = fs.readFileSync(path.join(ROOT, 'public/favicon.svg'), 'utf8');
  assert.ok(fav.includes('<svg') && fav.includes('polygon'), 'custom illustrated SVG favicon');

  const png = fs.readFileSync(path.join(ROOT, 'public/og-card.png'));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'valid PNG signature');
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  assert.equal(w, 1200, 'og-card width is 1200');
  assert.equal(h, 630, 'og-card height is 630');
});

test('audio standing rules: zero synthesized oscillators and zero pop/plop/bubble files', () => {
  const audioJs = fs.readFileSync(path.join(ROOT, 'public/audio.js'), 'utf8');
  assert.equal(/createOscillator/i.test(audioJs), false, 'audio.js must not use createOscillator');
  const files = fs.readdirSync(path.join(ROOT, 'public/audio'));
  for (const f of files) {
    assert.equal(/pop|plop|bubble/i.test(f), false, `no pop/plop/bubble audio file allowed: ${f}`);
  }
  for (const id of [...AudioMap.FILES, ...AudioMap.MUSIC_FILES]) {
    const p = path.join(ROOT, 'public/audio', id + '.mp3');
    assert.ok(fs.existsSync(p) && fs.statSync(p).size > 500, `missing/empty audio asset: ${id}.mp3`);
  }
});

test('chat passes normal words through unfiltered', () => {
  assert.equal(Chat.mask('damn nice trade bro!'), 'damn nice trade bro!');
});

test('computeSuperlatives awards distinct Island Superlatives from match stats', () => {
  const st = E.newGame([
    { id: 'p0', name: 'Mike', color: '#cc3a30', bot: false },
    { id: 'p1', name: 'Bot A', color: '#1d5f80', bot: true },
    { id: 'p2', name: 'Bot B', color: '#2d7a47', bot: true },
  ], { seed: 42 });
  st.stats[0].trades = 5;
  st.stats[1].roads = 7;
  st.longestRoad = { owner: 1, len: 7 };
  st.stats[2].robbed = 4;
  st.stats[0].gained = 32;
  st.phase = 'over';
  st.winner = 0;

  const sups = E.computeSuperlatives(st);
  assert.ok(sups.length >= 3 && sups.length <= 4, '3-4 superlatives awarded');
  assert.ok(sups.some(a => a.id === 'tradeBaron' && a.seat === 0));
  assert.ok(sups.some(a => a.id === 'roadKing' && a.seat === 1));
  assert.ok(sups.some(a => a.id === 'robberMagnet' && a.seat === 2));

  const v = E.viewFor(st, 0);
  assert.equal(v.superlatives.length, sups.length);
});

test('createSolo starts a 3-player game immediately and rematch starts a fresh island', async () => {
  const srv = createGameServer({ botDelay: 20 });
  await new Promise(r => srv.listen(0, r));
  const url = `http://127.0.0.1:${srv.server.address().port}`;
  const client = Client(url, { transports: ['websocket'] });
  try {
    const firstGame = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout waiting for solo game')), 5000);
      client.on('state', (d) => {
        if (d.game && d.room && d.room.seats.length === 3) { clearTimeout(t); resolve(d); }
      });
      client.on('connect', () => {
        client.emit('createSolo', { playerId: 'soloTester01', name: 'Mike', bots: 2 });
      });
    });
    assert.equal(firstGame.room.seats.length, 3);
    assert.equal(firstGame.room.seats.filter(s => s.bot).length, 2);
    assert.equal(firstGame.game.phase, 'setup');

    // End game early so we can test superlatives + rematch
    const overState = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout waiting for over state')), 5000);
      client.on('state', (d) => {
        if (d.game && d.game.phase === 'over') { clearTimeout(t); resolve(d); }
      });
      client.emit('endGame');
    });
    assert.equal(overState.game.phase, 'over');
    assert.ok(Array.isArray(overState.game.superlatives));

    // Quick Rematch
    const rematchState = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout waiting for rematch')), 5000);
      client.on('state', (d) => {
        if (d.game && d.game.phase === 'setup') { clearTimeout(t); resolve(d); }
      });
      client.emit('rematch');
    });
    assert.equal(rematchState.game.phase, 'setup');
  } finally {
    client.close();
    srv.close();
  }
});
