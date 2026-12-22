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
    const musicFiles = env.musicFiles || [];
    const playlists = env.playlists || {};
    const onChange = env.onChange || function () {};
    const rnd = env.random || Math.random;
    const BGM_FADE = 2;

    const num = (k, d) => { const v = storage.getItem('ri.' + k); return v === null || v === undefined ? d : Number(v); };
    const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));
    const settings = {
      sfx: num('sfx', 1) === 1,
      music: num('music', 0) === 1,
      vol: clamp01(num('vol', 0.7)),
      bgm: num('bgm', 1) === 1,
      bgmVol: clamp01(num('bgmVol', 0.32)),
      masterVol: clamp01(num('master', 1)), // pause menu: Master volume + Mute (everything), saved on this device
      mute: num('mute', 0) === 1,
    };
    const save = (k, v) => { try { storage.setItem('ri.' + k, String(v)); } catch (e) { /* private mode */ } };

    let ctx = null, out = null, master = null, musicGain = null, musicSrc = null, bgmGain = null;
    const buffers = new Map();
    const failed = new Set();
    let loading = null, unlocked = false, bgmGen = 0, bgmCurrent = null, bgmUpcoming = null, scene = 'lobby';
    const stats = { played: 0, skipped: 0, failed: 0, by: {}, bgmStarted: 0 };

    function ensureCtx() {
      if (ctx || !AC) return ctx;
      try {
        ctx = new AC();
        out = ctx.createGain(); out.gain.value = settings.mute ? 0 : settings.masterVol; out.connect(ctx.destination);
        master = ctx.createGain(); master.gain.value = settings.vol; master.connect(out);
        musicGain = ctx.createGain(); musicGain.gain.value = 0.55; musicGain.connect(master);
        bgmGain = ctx.createGain(); bgmGain.gain.value = settings.bgmVol; bgmGain.connect(out);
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

    function allFiles() {
      const seen = new Set();
      const out = [];
      for (const n of files.concat(musicFiles)) if (!seen.has(n)) { seen.add(n); out.push(n); }
      return out;
    }

    function preload() {
      if (loading) return loading;
      if (!ensureCtx() || !doFetch) return Promise.resolve();
      loading = Promise.all(allFiles().map(async (name) => {
        try {
          const res = await doFetch(base + name + '.mp3');
          if (!res || !res.ok) throw new Error('http ' + (res && res.status));
          const audio = await decode(await res.arrayBuffer());
          if (audio) buffers.set(name, audio); else throw new Error('decode');
        } catch (e) { failed.add(name); stats.failed++; }
      })).then(() => { if (settings.music) startMusic(); if (settings.bgm) startBgm(); });
      return loading;
    }

    // iOS only lets audio start inside a user gesture: resume the context and play one silent buffer.
    function unlock() {
      if (!ensureCtx()) return;
      if (unlocked) {
        // Later gestures: iOS can leave the context suspended/interrupted (silent switch, app switch, lock).
        try { if (ctx.state !== 'running' && ctx.state !== 'closed' && ctx.resume) { const p = ctx.resume(); if (p && p.then) p.then(() => { if (settings.bgm && !bgmCurrent) startBgm(); }, () => {}); else if (p && p.catch) p.catch(() => {}); } } catch (e) { /* ignore */ }
        if (ctx.state === 'running' && settings.bgm && !bgmCurrent) startBgm();
        return;
      }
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
        if (name === 'game_start') duck(3.4, 0.2);
        return true;
      } catch (e) { stats.skipped++; return false; }
    }

    function playPlan(items) { for (const it of items || []) play(it.sound, it.vol, it.at); }

    // Like play(), but returns a handle whose stop() cuts the sound off right away (the idle-turn alert).
    // Goes through the same effects gain and master output, so Mute / Sound effects off silence it.
    function playHandle(name, vol) {
      try {
        if (!settings.sfx || !ctx) { stats.skipped++; return null; }
        const buf = buffers.get(name);
        if (!buf) { stats.skipped++; return null; }
        const src = ctx.createBufferSource(); src.buffer = buf;
        const g = ctx.createGain(); g.gain.value = vol === undefined ? 1 : vol;
        src.connect(g); g.connect(master);
        src.start(0);
        stats.played++; stats.by[name] = (stats.by[name] || 0) + 1;
        return { stop() { try { src.stop(); } catch (e) { /* already ended */ } try { src.disconnect(); g.disconnect(); } catch (e) { /* ignore */ } } };
      } catch (e) { stats.skipped++; return null; }
    }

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

    function listFor(sc) {
      const named = playlists[sc];
      const names = (named && named.length) ? named : musicFiles;
      return names.filter((n) => buffers.has(n));
    }

    function pickNext(prev) {
      const names = listFor(scene);
      if (!names.length) return null;
      if (names.length === 1) return names[0];
      const pool = prev ? names.filter((n) => n !== prev) : names;
      return pool[Math.floor(rnd() * pool.length)];
    }

    function duck(seconds, depth) {
      if (!bgmGain || !ctx) return;
      const p = bgmGain.gain;
      const now = ctx.currentTime || 0;
      const cur = settings.bgmVol;
      const low = cur * (depth === undefined ? 0.2 : depth);
      if (typeof p.cancelScheduledValues === 'function' && typeof p.linearRampToValueAtTime === 'function') {
        p.cancelScheduledValues(now);
        p.setValueAtTime(typeof p.value === 'number' ? p.value : cur, now);
        p.linearRampToValueAtTime(low, now + 0.12);
        p.setValueAtTime(low, now + Math.max(0.6, (seconds || 3) - 0.7));
        p.linearRampToValueAtTime(cur, now + (seconds || 3));
      }
    }

    function fadeStop(n, sec) {
      if (!n) return;
      try {
        const now = ctx ? ctx.currentTime : 0;
        const p = n.g && n.g.gain;
        if (p && typeof p.cancelScheduledValues === 'function') {
          p.cancelScheduledValues(now);
          p.setValueAtTime(typeof p.value === 'number' ? p.value : 1, now);
          p.linearRampToValueAtTime(0, now + sec);
          n.src.stop(now + sec + 0.02);
        } else {
          n.src.stop();
        }
      } catch (e) { /* already stopped */ }
    }

    function shapeGain(g, start, fade, dur) {
      const p = g && g.gain;
      if (p && typeof p.setValueAtTime === 'function' && typeof p.linearRampToValueAtTime === 'function') {
        p.setValueAtTime(0, start);
        p.linearRampToValueAtTime(1, start + fade);
        p.setValueAtTime(1, start + Math.max(fade, dur - fade));
        p.linearRampToValueAtTime(0, start + dur);
      } else if (p) {
        p.value = 1;
      }
    }

    function makeBgmNode(name, when) {
      const buf = buffers.get(name);
      if (!buf || !ctx || !bgmGain) return null;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      const dur = buf.duration || 1;
      const fade = Math.min(BGM_FADE, dur / 3);
      const start = when;
      shapeGain(g, start, fade, dur);
      src.connect(g); g.connect(bgmGain);
      src.start(start);
      stats.bgmStarted++;
      return { src, g, name, start, dur, fade };
    }

    function stopNode(n, quick) {
      if (!n) return;
      try {
        const now = ctx ? ctx.currentTime : 0;
        const p = n.g && n.g.gain;
        if (!quick && p && typeof p.cancelScheduledValues === 'function') {
          p.cancelScheduledValues(now);
          p.setValueAtTime(typeof p.value === 'number' ? p.value : 0, now);
          p.linearRampToValueAtTime(0, now + 0.15);
          n.src.stop(now + 0.16);
        } else {
          n.src.stop();
        }
      } catch (e) { /* already stopped */ }
      try { n.src.disconnect(); n.g.disconnect(); } catch (e) { /* ignore */ }
    }

    function armEnded(node, gen) {
      if (!node || !node.src) return;
      node.src.onended = function () {
        if (gen !== bgmGen || !settings.bgm) return;
        if (bgmCurrent === node) bgmCurrent = bgmUpcoming;
        bgmUpcoming = null;
        if (bgmCurrent && scene !== 'victory') scheduleUpcoming(bgmCurrent, gen);
      };
    }

    function scheduleUpcoming(current, gen) {
      if (gen !== bgmGen || !current || bgmUpcoming) return;
      const next = pickNext(current.name);
      if (!next) return;
      const when = current.start + current.dur - current.fade;
      bgmUpcoming = makeBgmNode(next, when);
      armEnded(bgmUpcoming, gen);
    }

    function startBgm() {
      try {
        if (!settings.bgm || !ctx || bgmCurrent || bgmUpcoming) return;
        const first = pickNext(null);
        if (!first) return;
        const gen = bgmGen;
        const now = ctx.currentTime || 0;
        bgmCurrent = makeBgmNode(first, now);
        armEnded(bgmCurrent, gen);
        if (scene !== 'victory') scheduleUpcoming(bgmCurrent, gen);
      } catch (e) { bgmCurrent = null; bgmUpcoming = null; }
    }

    function stopBgm() {
      bgmGen++;
      stopNode(bgmCurrent, false);
      stopNode(bgmUpcoming, true);
      bgmCurrent = null;
      bgmUpcoming = null;
    }

    function setScene(sc) {
      if (sc !== 'lobby' && sc !== 'game' && sc !== 'victory') return;
      if (sc === scene) return;
      scene = sc;
      if (!settings.bgm || !ctx) return;
      if (bgmCurrent || bgmUpcoming) {
        bgmGen++;
        fadeStop(bgmCurrent, 1.2);
        fadeStop(bgmUpcoming, 0.4);
        bgmCurrent = null;
        bgmUpcoming = null;
        startBgm();
      }
    }
    function setSfx(on) { settings.sfx = !!on; save('sfx', on ? 1 : 0); onChange(); }
    function setMusic(on) { settings.music = !!on; save('music', on ? 1 : 0); if (on) { unlock(); startMusic(); } else stopMusic(); onChange(); }
    function setBgm(on) { settings.bgm = !!on; save('bgm', on ? 1 : 0); if (on) { unlock(); startBgm(); } else stopBgm(); onChange(); }
    function setVolume(v) { settings.vol = clamp01(v); save('vol', settings.vol); if (master) master.gain.value = settings.vol; onChange(); }
    function applyOut() { if (out && out.gain) out.gain.value = settings.mute ? 0 : settings.masterVol; }
    function setMasterVol(v) { settings.masterVol = clamp01(v); save('master', settings.masterVol); applyOut(); onChange(); }
    function setMute(on) { settings.mute = !!on; save('mute', on ? 1 : 0); applyOut(); onChange(); }
    function setBgmVol(v) {
      settings.bgmVol = clamp01(v);
      save('bgmVol', settings.bgmVol);
      if (bgmGain) {
        const p = bgmGain.gain, now = ctx ? ctx.currentTime : 0;
        if (p && typeof p.cancelScheduledValues === 'function') { p.cancelScheduledValues(now); p.setValueAtTime(settings.bgmVol, now); }
        else p.value = settings.bgmVol;
      }
      onChange();
    }
    function suspend() { try { if (ctx && ctx.state === 'running' && ctx.suspend) ctx.suspend(); } catch (e) { /* ignore */ } }
    function resume() { try { if (ctx && unlocked && ctx.state === 'suspended' && ctx.resume) { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } } catch (e) { /* ignore */ } }

    return {
      settings, stats, unlock, preload, play, playPlan, playHandle,
      setSfx, setMusic, setBgm, setVolume, setBgmVol, setMasterVol, setMute, setScene, suspend, resume,
      has: (n) => buffers.has(n), missing: () => [...failed], loaded: () => buffers.size,
      nowPlaying: () => (bgmCurrent && bgmCurrent.name) || null,
      get scene() { return scene; },
      get supported() { return !!AC; },
      get muted() { return settings.mute || !settings.sfx && !settings.music && !settings.bgm; },
    };
  }
  return { create };
});
