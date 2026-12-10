'use strict';
// After building a road, road mode stays on so the next road (for example continuing along the
// coast) can be placed right away, without reopening Build -> Road. It ends by itself when no
// road can be placed anymore (out of wood + brick). iPhone-sized viewport, touch taps.
const test = require('node:test');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const { createGameServer } = require('../server');
const { geoOf } = require('../lib/board');

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const wait = (ms) => new Promise(r => setTimeout(r, ms));

for (const mode of ['classic', 'rivers', 'fishing']) {
  test(`road mode stays on after each road: coastal chain on a phone (${mode})`, { timeout: 180000 }, async () => {
    const srv = createGameServer({ botDelay: 600000 });
    await new Promise(r => srv.listen(0, r));
    const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    try {
      const page = await browser.newPage();
      const errs = []; page.on('pageerror', e => errs.push(e.message));
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.goto(`http://localhost:${srv.server.address().port}`);
      await page.type('#name', 'Mike'); await page.$eval('#btn-create', b => b.click());
      await page.waitForSelector('#lobby:not(.hidden)');
      for (let i = 0; i < 2; i++) { await page.$eval('#btn-bot', b => b.click()); await wait(80); }
      if (mode !== 'classic') await page.$eval(`#game-mode [data-game-mode="${mode}"]`, b => b.click());
      await wait(150);
      await page.$eval('#btn-start', b => b.click()); await page.waitForSelector('#game:not(.hidden)'); await wait(600);
      const room = [...srv.rooms.values()][0];
      const g = room.game, geo = geoOf(g.layout);
      // Mike's board: his house on the bottom coast where the two bottom tiles meet, with his road
      // going inland between them and a rival's roads past it.
      const coastV = geo.vertices.findIndex(v => v.y > 3 && v.hexes.length === 2 && v.hexes.every(h => geo.hexes[h].y > 2));
      const inland = geo.vertices[coastV].edges.find(e => geo.edges[e].hexes.length === 2);
      const top = geo.edges[inland].v.find(v => v !== coastV);
      const rival = geo.vertices[top].edges.filter(e => e !== inland);
      g.phase = 'main'; g.setup = null; g.step = 'main'; g.current = 0; g.turnNo = 1; g.dice = [4, 5];
      g.buildings = { [coastV]: { owner: 0, type: 'settlement' } };
      g.roads = { [inland]: 0 }; rival.forEach(e => { g.roads[e] = 1; });
      const h = g.players[0].hand; for (const r of Object.keys(h)) { g.bank[r] += h[r]; h[r] = 0; }
      h.wood = 3; h.brick = 3;
      srv.refresh(room.code); await wait(500);

      const inRoadMode = () => page.$eval('#actions', a => /Stop building/.test(a.innerText));
      const hl = () => page.$$eval('#board g.hit-e', els => els.map(e => Number(e.dataset.id)));
      const tapEdge = async (e) => {
        const p = await page.evaluate((e) => { const d = document.querySelector(`#board g.hit-e[data-id="${e}"] .e-dot`); if (!d) return null; const b = d.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, e);
        assert.ok(p, `edge ${e} is highlighted`);
        const topEl = await page.evaluate((x, y) => { const t = document.elementFromPoint(x, y); const k = t && t.closest('[data-k]'); return k ? k.dataset.k + k.dataset.id : null; }, p.x, p.y);
        assert.equal(topEl, 'e' + e, `edge ${e} highlight is on top at its middle (nothing covers it)`);
        await page.touchscreen.tap(p.x, p.y); await wait(450);
        assert.equal(await page.$eval('#confirm', c => c.classList.contains('hidden')), false, 'confirm bar opens');
        await page.$eval('#confirm-yes', b => b.click()); await wait(700);
      };
      await page.$eval('#a-build', b => b.click()); await wait(300);
      await page.$eval('#b-road', b => b.click()); await wait(400);

      // walk along the coast to the left, one road at a time, never reopening Build
      let from = coastV;
      let cur = geo.vertices[coastV].edges.filter(e => geo.edges[e].hexes.length === 1)[0];
      for (let k = 0; k < 3; k++) {
        assert.equal(await inRoadMode(), true, `still in road mode before coastal road ${k + 1}`);
        assert.ok((await hl()).includes(cur), `coastal edge ${cur} highlighted`);
        await tapEdge(cur);
        assert.equal(g.roads[cur], 0, `coastal road ${k + 1} built on edge ${cur}`);
        const end = geo.edges[cur].v.find(v => v !== from);
        const nxt = geo.vertices[end].edges.find(o => o !== cur && geo.edges[o].hexes.length === 1);
        from = end; cur = nxt;
        if (k < 2) assert.equal(await inRoadMode(), true, `road mode stays on after coastal road ${k + 1}`);
      }
      // 3 roads used 3 wood + 3 brick: nothing left, so road mode ends by itself
      assert.equal(h.wood, 0);
      assert.equal(await inRoadMode(), false, 'road mode ends when no road can be placed');
      assert.deepEqual(errs, []);
    } finally {
      await browser.close(); srv.close();
    }
  });
}
