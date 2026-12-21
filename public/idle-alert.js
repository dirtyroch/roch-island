'use strict';
// Idle-turn alert, styled like a car's "take over" warning: if it is the local human player's turn to act
// and they haven't touched anything in the first 5 seconds, a flashing electric-blue ring frames the screen
// and a loud recorded bell alert repeats until they interact. Any touch, click, or key press cancels it,
// and once cancelled it stays off until the next time this player is asked to act.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IdleAlert = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const IDLE_MS = 5000;
  const MAIN_IDLE_MS = 10000;
  const REPEAT_MS = 2000;

  // Which action this screen is being asked to take right now, or null when nothing is required of it.
  // Returns a string key; a new key means a new "please act" moment and restarts the 5-second clock.
  function actionKey(room, g) {
    if (!room || !g || room.started === false) return null;
    const m = g.me;
    if (!m || !Number.isInteger(m.seat)) return null; // spectator
    if (g.phase === 'over' || g.phase === 'lobby') return null;
    if (room.paused) return null;
    const seat = (room.seats || [])[m.seat];
    if (!seat || seat.bot || seat.auto) return null; // a bot (or a bot covering an away player) is acting
    const me = m.seat;
    // a 7: everyone holding more than 7 cards must discard, even when it isn't their turn
    if (g.step === 'discard') {
      return g.discardNeed && g.discardNeed[me] ? ['discard', g.turnNo, me, g.discardNeed[me]].join('|') : null;
    }
    if (g.current !== me) return null;
    switch (g.step) {
      case 'setupSettlement': case 'setupRoad': case 'roll': case 'main': case 'robber': case 'roadBuilding':
        return [g.turnNo, g.phase, g.step, me, g.step === 'roadBuilding' ? g.freeRoads : ''].join('|');
      default: return null;
    }
  }

  function create(env) {
    const doc = env.document;
    const audio = env.audio;
    const getState = env.getState; // () => ({ room, game })
    const now = env.now || (() => Date.now());
    const setT = env.setTimeout || setTimeout;
    const clearT = env.clearTimeout || clearTimeout;
    const setI = env.setInterval || setInterval;
    const clearI = env.clearInterval || clearInterval;

    let key = null;          // current action key
    let cancelled = false;   // the player interacted during this action
    let active = false;      // alert showing
    let idleTimer = null, repeatTimer = null, playing = null;
    let startedAt = 0;

    let el = doc.getElementById('fsd-alert');
    if (!el) {
      el = doc.createElement('div');
      el.id = 'fsd-alert';
      el.className = 'fsd-alert hidden';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<div class="fsd-ring"></div><div class="fsd-glow"></div><div class="fsd-pill">YOUR TURN</div>';
      doc.body.appendChild(el);
    }

    function ring() {
      playing = null;
      try { playing = audio && audio.playHandle ? audio.playHandle('turn_alert', 1) : null; } catch (e) { playing = null; }
    }
    function stopSound() {
      if (repeatTimer) { clearI(repeatTimer); repeatTimer = null; }
      if (playing) { try { playing.stop(); } catch (e) { /* ignore */ } playing = null; }
    }
    function activate() {
      idleTimer = null;
      if (active || cancelled || !key) return;
      active = true;
      el.classList.remove('hidden');
      doc.body.classList.add('fsd-on');
      ring();
      repeatTimer = setI(ring, REPEAT_MS);
    }
    function deactivate() {
      if (idleTimer) { clearT(idleTimer); idleTimer = null; }
      stopSound();
      if (active) { active = false; el.classList.add('hidden'); doc.body.classList.remove('fsd-on'); }
    }

    // Call after every state update (and on pause changes).
    function update() {
      const s = getState() || {};
      const k = actionKey(s.room, s.game);
      if (k === key) return;
      deactivate();
      key = k;
      cancelled = false;
      if (key) {
        const delay = s.game && s.game.step === 'main' ? MAIN_IDLE_MS : IDLE_MS;
        startedAt = now(); idleTimer = setT(activate, delay);
      }
    }

    // Any player interaction: cancel the pending timer or stop a running alert for this action.
    function interact() {
      if (!key || cancelled) return;
      cancelled = true;
      deactivate();
    }

    ['pointerdown', 'touchstart', 'keydown'].forEach((t) => doc.addEventListener(t, interact, { capture: true, passive: true }));
    doc.addEventListener('visibilitychange', () => { if (doc.hidden && active) stopSound(); else if (!doc.hidden && active && !repeatTimer) { ring(); repeatTimer = setI(ring, REPEAT_MS); } });

    return {
      update, interact,
      get active() { return active; },
      get key() { return key; },
      get cancelled() { return cancelled; },
      debug: () => ({ key, cancelled, active, waiting: !!idleTimer, elapsed: key ? now() - startedAt : 0 }),
    };
  }

  return { IDLE_MS, MAIN_IDLE_MS, REPEAT_MS, actionKey, create };
});
