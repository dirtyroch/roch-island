'use strict';
// Web Audio player. Decodes small mp3s once, plays them on demand. Never throws into the game:
// a missing file, a blocked AudioContext or a decode error just means that sound stays silent.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RochAudio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function create(env) {
    env = env || {};
    const AC = env.AudioContext;
    const doFetch = env.fetch;
    const storage = env.storage || { getItem() { return null; }, setItem() {} };
    const base = env.base || '/audio/';
    const files = env.files || [];
    const onChange = env.onChange || function () {};

    const num = (k, d) => { const v = storage.getItem('ri.' + k); return v === null || v === undefined ? d : Number(v); };
    const settings = { sfx: num('sfx', 1) === 1, music: num('music', 0) === 1, vol: Math.min(1, Math.max(0, num('vol', 0.7))) };
    const save = (k, v) => { try { storage.setItem('ri.' + k, String(v)); } catch (e) { /* private mode */ } };

    let ctx = null, master = null, musicGain = null, musicSrc = null;
    const buffers = new Map();
    const failed = new Set();
    let loading = null, unlocked = false;
    const stats = { played: 0, skipped: 0, failed: 0, by: {} };

    function ensureCtx() {
      if (ctx || !AC) return ctx;
      try {
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = settings.vol; master.connect(ctx.destination);
        musicGain = ctx.createGain(); musicGain.gain.value = 0.55; musicGain.connect(master);
      } catch (e) { ctx = null; }
      return ctx;
    }

    function decode(buf) {
      return new Promise((resolve) => {
        try {
          const p = ctx.decodeAudioData(buf, resolve, () => resolve(null)); // callback form for older Safari
          if (p && p.then) p.then(resolve, () => resolve(null));
        } catch (e) { resolve(null); }
      });
    }

    function preload() {
      if (loading) return loading;
      if (!ensureCtx() || !doFetch) return Promise.resolve();
      loading = Promise.all(files.map(async (name) => {
        try {
          const res = await doFetch(base + name + '.mp3');
          if (!res || !res.ok) throw new Error('http ' + (res && res.status));
          const audio = await decode(await res.arrayBuffer());
          if (audio) buffers.set(name, audio); else throw new Error('decode');
        } catch (e) { failed.add(name); stats.failed++; }
      })).then(() => { if (settings.music) startMusic(); });
      return loading;
    }

    // iOS only lets audio start inside a user gesture: resume the context and play one silent buffer.
    function unlock() {
      if (unlocked || !ensureCtx()) return;
      try {
        if (ctx.state === 'suspended' && ctx.resume) { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
        const b = ctx.createBuffer(1, 1, 22050); const s = ctx.createBufferSource();
        s.buffer = b; s.connect(ctx.destination); s.start(0);
        unlocked = true;
      } catch (e) { /* ignore */ }
      preload();
    }

    function play(name, vol, delay) {
      try {
        if (!settings.sfx || !ctx) { stats.skipped++; return false; }
        const buf = buffers.get(name);
        if (!buf) { stats.skipped++; return false; }
        const src = ctx.createBufferSource(); src.buffer = buf;
        const g = ctx.createGain(); g.gain.value = vol === undefined ? 1 : vol;
        src.connect(g); g.connect(master);
        src.start(ctx.currentTime + (delay || 0));
        stats.played++; stats.by[name] = (stats.by[name] || 0) + 1;
        return true;
      } catch (e) { stats.skipped++; return false; }
    }

    function playPlan(items) { for (const it of items || []) play(it.sound, it.vol, it.at); }

    function startMusic() {
      try {
        if (!settings.music || !ctx || musicSrc) return;
        const buf = buffers.get('waves');
        if (!buf) return;
        musicSrc = ctx.createBufferSource(); musicSrc.buffer = buf; musicSrc.loop = true;
        musicSrc.connect(musicGain); musicSrc.start(0);
      } catch (e) { musicSrc = null; }
    }
    function stopMusic() { try { if (musicSrc) { musicSrc.stop(); musicSrc.disconnect(); } } catch (e) { /* ignore */ } musicSrc = null; }

    function setSfx(on) { settings.sfx = !!on; save('sfx', on ? 1 : 0); onChange(); }
    function setMusic(on) { settings.music = !!on; save('music', on ? 1 : 0); if (on) { unlock(); startMusic(); } else stopMusic(); onChange(); }
    function setVolume(v) { settings.vol = Math.min(1, Math.max(0, Number(v) || 0)); save('vol', settings.vol); if (master) master.gain.value = settings.vol; onChange(); }
    function suspend() { try { if (ctx && ctx.state === 'running' && ctx.suspend) ctx.suspend(); } catch (e) { /* ignore */ } }
    function resume() { try { if (ctx && unlocked && ctx.state === 'suspended' && ctx.resume) { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } } catch (e) { /* ignore */ } }

    return {
      settings, stats, unlock, preload, play, playPlan, setSfx, setMusic, setVolume, suspend, resume,
      has: (n) => buffers.has(n), missing: () => [...failed], loaded: () => buffers.size,
      get supported() { return !!AC; }, get muted() { return !settings.sfx && !settings.music; },
    };
  }
  return { create };
});
