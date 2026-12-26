'use strict';
(function () {
  const A = window.ART, S = A.S;
  const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
  const COST = { road: { wood: 1, brick: 1 }, settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 }, city: { wheat: 2, ore: 3 }, dev: { sheep: 1, wheat: 1, ore: 1 }, ship: { wood: 1, sheep: 1 } };
  const DEV = {
    knight: { name: 'Knight', icon: '🤠', text: 'Move the bandit and steal a card. Three or more knights can earn Largest Army (+2).' },
    vp: { name: 'Victory Point', icon: '⭐', text: 'Worth 1 point. It stays hidden and counts automatically.' },
    roadBuilding: { name: 'Road Building', icon: '🛤️', text: 'Build 2 roads for free.' },
    yearOfPlenty: { name: 'Year of Plenty', icon: '🎁', text: 'Take any 2 resources from the bank.' },
    monopoly: { name: 'Monopoly', icon: '💰', text: 'Name a resource. Everyone gives you all of theirs.' },
  };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem('ri.' + k); } catch { return null; } },
    set(k, v) { try { if (v === null) localStorage.removeItem('ri.' + k); else localStorage.setItem('ri.' + k, v); } catch { /* private mode */ } },
  };
  let pid = store.get('pid');
  if (!pid || !/^[a-z0-9-]{8,40}$/i.test(pid)) { pid = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); store.set('pid', pid); }

  // ---------- buddy (avatar) ----------
  // Same idea as Rochasaurus Rex: an emoji buddy and a color, remembered on this device, no account.
  // The color is the player's seat color, so the buddy, the card, and the log all match.
  const AVATARS = ['🦕', '🐊', '🐢', '🦎', '🐉', '🥚', '🌋', '🦴', '🌵', '🤠', '🐸', '🦊', '🐼', '🐙', '🦄', '🐧'];
  const pal = window.SEAT_PALETTE;
  const SEAT_COLORS = pal.SEATS.map(s => [s.hex, s.name]);
  const onColorText = pal.onColorText;
  const MAX_SEATS = 6;
  const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
  function loadBuddy() {
    let b = null;
    try { b = JSON.parse(store.get('avatar') || 'null'); } catch { b = null; }
    if (!b || !AVATARS.includes(b.avatar)) b = { avatar: pickOne(AVATARS.slice(0, 6)), color: (b && SEAT_COLORS.some(c => c[0] === b.color)) ? b.color : null };
    if (b.color && !SEAT_COLORS.some(c => c[0] === b.color)) b.color = null;
    return b;
  }
  let buddy = loadBuddy();
  const saveBuddy = () => store.set('avatar', JSON.stringify(buddy));
  saveBuddy();
  const avatarHTML = (emoji, color, cls) => `<span class="avatar${cls ? ' ' + cls : ''}" style="background:${esc(color || '#cfd8dc')}" aria-hidden="true">${esc(emoji || '❔')}</span>`;
  const tint = (hex, a) => { const m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return `rgba(120,130,140,${a})`; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  const pcStyle = (color, a) => `--pc:${color};--pt:${tint(color, a ?? 0.2)};--pk:${onColorText(color)}`;
  const buddyPrefs = () => ({ avatar: buddy.avatar, color: buddy.color || undefined });

  const st = { room: null, game: null, geo: null, mode: null, sel: null, lastLog: -1, boardKey: '', vb: null, fit: null, lastDice: null, sheet: null, draft: null };
  const socket = io({ transports: ['websocket', 'polling'] });
  const side = window.RochSide.create({ socket, store });

  // ---------- sound ----------
  const audio = window.RochAudio.create({
    AudioContext: window.AudioContext || window.webkitAudioContext,
    fetch: window.fetch ? window.fetch.bind(window) : null,
    storage: (() => { try { return window.localStorage; } catch { return null; } })() || undefined,
    files: window.AudioMap.FILES,
    musicFiles: window.AudioMap.MUSIC_FILES,
    playlists: window.AudioMap.PLAYLISTS,
    onChange: () => paintSound(),
  });
  window.__audio = audio; // handy for the browser playtest
  const evCursor = window.AudioMap.makeCursor();
  function paintSound() {
    const icon = audio.settings.sfx ? (audio.settings.vol < 0.01 ? '🔈' : '🔊') : '🔇';
    document.querySelectorAll('.snd-ui').forEach(b => { b.textContent = icon; b.classList.toggle('off', !audio.settings.sfx); });
    if ((st.sheet === 'settings' || st.sheet === 'menu') && !st.noRefresh) { $('sheet')._html = null; refreshSheet(); }
  }
  // iOS/Safari only start audio from a real tap, so the first touch unlocks it
  const idleAlert = window.IdleAlert.create({ document, audio, getState: () => ({ room: st.room, game: st.game }) });
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach(t => document.addEventListener(t, () => audio.unlock(), { capture: true, passive: true }));
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (b && !b.disabled && b.id !== 'snd-fab' && !b.classList.contains('snd-ui')) audio.play('tap', 0.8); }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) audio.suspend(); else audio.resume(); });
  document.querySelectorAll('.snd-ui').forEach(b => { b.onclick = () => openSheet(G() ? 'menu' : 'settings'); });
  $('btn-menu').onclick = () => { if (st.sheet === 'menu') closeSheet(); else openSheet('menu', { page: 'main' }); };

  // ---------- keyboard (desktop): Esc closes (trade modal dismisses to a chip, it does not decline), Enter accepts an open offer, Space/Enter rolls or ends your turn, arrows flip How to play ----------
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const howtoOpen = !$('howto').classList.contains('hidden');
    if (e.key === 'Escape') {
      if (howtoOpen) closeHowto();
      else if (isTradeModalOpen()) dismissTradeModal();
      else if (st.sheet && st.sheet !== 'discard') closeSheet();
      else if (!$('confirm').classList.contains('hidden')) $('confirm-no').click();
      else if (G() && !$('game').classList.contains('hidden') && !(window.RochSide && side.state.open)) openSheet('menu', { page: 'main' }); // Esc opens the pause menu on PC
      return;
    }
    if (howtoOpen) {
      if (e.key === 'ArrowRight') { e.preventDefault(); hwGo(Math.min(window.HOWTO.count - 1, hwIdx + 1)); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); hwGo(Math.max(0, hwIdx - 1)); }
      return;
    }
    if (isTradeModalOpen()) {
      if (e.key === 'Enter' && tag !== 'BUTTON' && !e.repeat) {
        const yes = $('tb-yes');
        if (yes && !yes.disabled) { e.preventDefault(); yes.click(); }
      }
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && tag !== 'BUTTON' && !e.repeat && !st.sheet && G() && !$('game').classList.contains('hidden')) {
      const b = $('a-roll') || (!st.mode ? $('a-end') : null);
      if (b && !b.disabled) { e.preventDefault(); b.click(); }
    }
  });

  // ---------- screens ----------
  function syncMusicScene(id) {
    try {
      if (id === 'game') {
        const g = G();
        audio.setScene(g && g.phase === 'over' ? 'victory' : 'game');
      } else audio.setScene('lobby');
    } catch (e) { /* sound must never break the game */ }
  }
  function show(id) {
    for (const s of ['home', 'lobby', 'game']) $(s).classList.toggle('hidden', s !== id);
    $('snd-fab').classList.toggle('hidden', id === 'game');
    if (id === 'game') { const h = document.querySelector('.home-toast'); if (h) h.classList.remove('show'); }
    syncMusicScene(id);
  }
  A.logo($('logo-hexes'));
  $('name').value = store.get('name') || '';
  const linkCode = (location.pathname.match(/^\/r\/([A-Za-z]{4})/) || [])[1];
  if (linkCode) $('code').value = linkCode.toUpperCase();

  function myName() { const n = $('name').value.trim(); if (n) store.set('name', n); return n; }
  $('btn-create').onclick = () => { if (!myName()) return askName(); socket.emit('create', { playerId: pid, name: myName(), ...buddyPrefs() }); };
  if ($('btn-solo')) $('btn-solo').onclick = () => {
    const nm = myName() || 'Settler';
    if (!$('name').value.trim()) { $('name').value = nm; store.set('name', nm); }
    socket.emit('createSolo', { playerId: pid, name: nm, bots: 2, ...buddyPrefs() });
  };
  $('btn-join').onclick = () => {
    const code = $('code').value.trim().toUpperCase();
    if (code.length !== 4) return toast('Type the 4-letter room code.', true);
    if (!myName()) return askName();
    socket.emit('join', { code, playerId: pid, name: myName(), ...buddyPrefs() });
  };
  $('code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });
  function askName() { $('name').focus(); toast('Type your name first.', true); }
  $('btn-rules').onclick = () => openHowto();
  $('btn-rules2').onclick = () => openHowto();
  $('btn-help').onclick = () => openHowto();
  $('btn-bot').onclick = () => socket.emit('addBot');
  $('btn-start').onclick = () => socket.emit('start');
  $('btn-leave').onclick = () => { evCursor.reset(); socket.emit('leaveRoom'); store.set('code', null); st.room = null; st.game = null; try { idleAlert.update(); } catch (e) { /* ignore */ } history.replaceState(null, '', '/'); show('home'); };
  $('btn-share').onclick = async () => {
    const url = `${location.origin}/r/${st.room.code}`;
    try { if (navigator.share) await navigator.share({ title: 'Roch Island', text: `Join my Roch Island game. Code ${st.room.code}`, url }); else { await navigator.clipboard.writeText(url); toast('Invite link copied.'); } } catch { /* cancelled */ }
  };

  // ---------- socket ----------
  function hello() {
    const code = linkCode ? linkCode.toUpperCase() : store.get('code');
    if (code) socket.emit('hello', { code, playerId: pid, name: myName(), join: !!linkCode && !!myName(), ...buddyPrefs() });
  }
  socket.on('connect', hello);
  socket.on('hello', (d) => {
    if (d.ok) { store.set('code', d.code); if (location.pathname !== '/r/' + d.code) history.replaceState(null, '', '/r/' + d.code); return; }
    store.set('code', null);
    if (d.room && d.started) toast('That game already started.', true);
    else if (d.room && d.full) toast('That room is full.', true);
    else if (d.room) { toast('Type your name and tap Join.'); setTimeout(() => $('name').focus(), 50); }
    show('home');
  });
  socket.on('kicked', () => { st.game = null; try { idleAlert.update(); } catch (e) { /* ignore */ } store.set('code', null); st.room = null; show('home'); toast('You were removed from the room.', true); });
  socket.on('oops', (d) => toast(d.msg, true));
  socket.on('disconnect', () => toast('Reconnecting…'));
  socket.on('state', (d) => {
    if (d.game && d.game.clock && d.game.clock.now) clockSkew = d.game.clock.now - Date.now(); // phones' clocks can be off
    const prevSpeed = st.room && st.room.speed, prevPaused = !!(st.room && st.room.paused);
    st.room = d.room; const prev = st.game; st.game = d.game;
    st.announced = false;
    try {
      const fresh = evCursor.next(d.game);
      if (fresh.length) {
        audio.playPlan(window.AudioMap.plan(fresh, d.game && d.game.me ? d.game.me.seat : -1));
        if (d.game) st.announced = announce(fresh, d.game);
      }
    } catch (e) { /* sound and move banners must never break the game */ }
    // the host's saved bot speed applies to a room once, when we first see it
    if (d.room && st.speedRoom !== d.room.code) {
      st.speedRoom = d.room.code;
      const sv = store.get('speed');
      if (sv && d.room.hostId === pid && ['slow', 'normal', 'fast'].includes(sv) && sv !== d.room.speed) socket.emit('speed', { speed: sv });
    }
    if ((st.sheet === 'settings' || st.sheet === 'menu') && d.room && (prevSpeed !== d.room.speed || prevPaused !== !!d.room.paused)) { $('sheet')._html = null; refreshSheet(); }
    side.onState(d, prev);
    if (!d.game) { renderLobby(); show('lobby'); try { idleAlert.update(); } catch (e) { /* ignore */ } return; }
    if (!prev || prev.turnNo !== d.game.turnNo || prev.step !== d.game.step) { st.mode = null; st.sel = null; }
    show('game');
    ensureGeo().then(() => renderGame(prev));
    try { idleAlert.update(); } catch (e) { /* the alert must never break the game */ }
  });
  setInterval(() => { if (st.room) fetch('/healthz').catch(() => {}); }, 4 * 60 * 1000); // keep the free server awake mid-game

  // 3-4 players use the classic island, 5-6 the big one. Each is fetched once and kept.
  const geoCache = {};
  async function ensureGeo() {
    const lay = ['big', 'isles', 'isles6'].includes(st.game && st.game.layout) ? st.game.layout : 'classic';
    // one request per island, shared by every state update that arrives while it loads
    if (!geoCache[lay]) geoCache[lay] = fetch(lay === 'classic' ? '/geo.json' : '/geo.json?layout=' + lay).then(r => r.json()).catch(e => { delete geoCache[lay]; throw e; });
    const geo = await geoCache[lay];
    if (st.geo !== geo) { st.geo = geo; st.boardKey = ''; st.vb = null; const fx = $('board-fx'); if (fx) fx._bounds = null; }
  }

  // ---------- what just happened: banner, big dice, pings, gains, activity log ----------
  const FACES = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  const PIECE_ICON = { road: '🛤️', settlement: '🏠', city: '🏙️' };
  const ACH = { road: ['🛣️', 'took Longest Road'], army: ['🛡️', 'took Largest Army'], island: ['🏝️', 'settled a new island (+2)'], harbor: ['⚓', 'is Harbor Boss (+2)'] };
  const PIECE_NAME = { road: 'road', settlement: 'settlement', city: 'city' };
  const PRIORITY = ['win', 'timeout', 'start', 'roll', 'bandit', 'steal', 'knight', 'build', 'devPlay', 'bankTrade', 'devEmpty', 'devBuy', 'tradeDone', 'tradeClosed', 'tradeOffer', 'tradeCounter', 'tradeDecline', 'discard', 'achieve', 'turn'];
  const resTok = (r) => `{{${r}}}`;
  const gainsOf = (e) => Object.entries(e.got || {}).map(([r, n]) => `+${n}${resTok(r)}`).join(' ');
  const bundleEmoji = (b) => RES.filter(r => b && b[r]).map(r => `${b[r]}${resTok(r)}`).join(' ');
  function enrich(s) {
    return esc(s == null ? '' : String(s)).replace(/\{\{(\w+)\}\}/g, (_, r) => A.mark(r, 16));
  }
  function injectMarks(html) {
    return String(html == null ? '' : html).replace(/\{\{(\w+)\}\}/g, (_, r) => A.mark(r, 16));
  }
  let bannerTimer = null, diceTimer = null, pingTimer = null, gainTimer = null;

  function describe(fresh, g) {
    const mine = g.me ? g.me.seat : -1;
    const nm = (s) => (s === mine ? 'You' : (g.players[s] ? g.players[s].name : 'Someone'));
    const has2 = (k) => fresh.find(e => e.k === k);
    const kind = PRIORITY.find(k => has2(k));
    if (!kind) return null;
    const e = has2(kind);
    const gains = fresh.filter(x => x.k === 'gain');
    const gainLine = gains.map(x => `${nm(x.seat)} ${gainsOf(x)}`).join('  ·  ');
    const subs = [];
    let head = { seat: e.seat === undefined ? null : e.seat, icon: '', title: '' };
    switch (kind) {
      case 'win': head = { seat: e.seat, icon: '🏆', title: `${nm(e.seat)} won the game!` }; break;
      case 'timeout': head = { seat: e.seat, icon: '⏱️', title: timeoutTitle(e, nm) }; break;
      case 'start': head = { seat: null, icon: '⚔️', title: 'The game begins!' }; subs.push(`${nm(g.current)} ${g.current === mine ? 'place' : 'places'} first`); break;
      case 'roll': {
        const sum = e.dice[0] + e.dice[1];
        head = { seat: e.seat, icon: '🎲', title: `${nm(e.seat)} rolled ${e.dice[0]} + ${e.dice[1]} = ${sum}` };
        if (sum === 7) subs.push(fresh.some(x => x.k === 'seven') && g.step === 'discard' ? 'Seven! Big hands discard half, then the bandit moves.' : 'Seven! The bandit moves.');
        else subs.push(gainLine || 'Nobody gets anything this time.');
        break;
      }
      case 'bandit': {
        const h = g.board.hexes[e.hex];
        head = { seat: e.seat, icon: '🤠', title: `${nm(e.seat)} moved the bandit${h ? ' to ' + (h.res && h.res !== 'desert' ? resTok(h.res) : 'the desert') + (h.num ? ' ' + h.num : '') : ''}` };
        const s = fresh.find(x => x.k === 'steal' && x.from !== null && x.from !== undefined);
        if (s) {
          const ls = g.lastSteal && g.lastSteal.from === s.from && g.lastSteal.to === s.to ? g.lastSteal : null;
          const what = ls && ls.res ? ' ' + resTok(ls.res) : ' a card';
          subs.push(s.to === mine ? `You stole${what} from ${nm(s.from)}` : s.from === mine ? `${nm(s.to)} stole${what} from you!` : `${nm(s.to)} stole a card from ${nm(s.from)}`);
        }
        break;
      }
      case 'steal': head = { seat: e.to, icon: '💰', title: `${nm(e.to)} played Monopoly on ${e.res ? resTok(e.res) : ''} and took ${e.n}` }; break;
      case 'knight': head = { seat: e.seat, icon: '🤠', title: `${nm(e.seat)} played a Knight` }; subs.push('Now the bandit moves'); break;
      case 'build': {
        const setup = g.phase === 'setup' || (g.turnNo === 1 && g.step === 'roll'); // the last setup road lands in turn 1's roll step
        head = { seat: e.seat, icon: PIECE_ICON[e.piece] || '🔨', title: `${nm(e.seat)} ${setup ? 'placed' : 'built'} a ${PIECE_NAME[e.piece] || 'piece'}` };
        if (gains.length) subs.push(gainLine);
        { const rv = fresh.filter(x => x.k === 'reveal').flatMap(x => x.hexes || []); if (rv.length) subs.push('❓ Fog lifts: ' + rv.map(hi => { const h = g.board.hexes[hi]; return h ? (h.res === 'desert' ? 'desert' : h.res === 'lake' ? 'lake' : h.res) + (h.num ? ' ' + h.num : '') : ''; }).filter(Boolean).join(', ')); }
        break;
      }
      case 'devPlay': head = { seat: e.seat, icon: '🛤️', title: `${nm(e.seat)} played Road Building` }; subs.push('2 free roads'); break;
      case 'bankTrade':
        head = e.card === 'yearOfPlenty' ? { seat: e.seat, icon: '🎁', title: `${nm(e.seat)} played Year of Plenty` }
          : { seat: e.seat, icon: '🏦', title: `${nm(e.seat)} traded with the bank` };
        if (e.give) subs.push(`${e.ratio * e.n}${resTok(e.give)} → ${e.n}${resTok(e.get)}`);
        break;
      case 'devEmpty': head = { seat: null, icon: '🃏', title: 'The last development card was bought, no more left' }; break;
      case 'devBuy': head = { seat: e.seat, icon: '🃏', title: `${nm(e.seat)} bought a development card` }; break;
      case 'tradeDone':
        head = { seat: e.seat, icon: '🤝', title: `${nm(e.seat)} traded with ${nm(e.with)}` };
        if (e.give) subs.push(`${nm(e.seat)} gave ${bundleEmoji(e.give)}, got ${bundleEmoji(e.want)}`);
        break;
      case 'tradeCounter':
        head = { seat: e.seat, icon: '🤝', title: `${nm(e.seat)} sent a counter-offer` };
        subs.push(`gives ${bundleEmoji(e.give)}, wants ${bundleEmoji(e.want)}`);
        break;
      case 'tradeOffer':
        head = { seat: e.seat, icon: '🤝', title: e.open ? `${nm(e.seat)} is looking for ${bundleEmoji(e.want)}` : `${nm(e.seat)} offered a trade` };
        if (e.give) subs.push(`${bundleEmoji(e.give)} for ${bundleEmoji(e.want)}`);
        break;
      case 'tradeDecline':
        head = { seat: e.seat, icon: '🙅', title: e.reason === 'cantAfford' ? `${nm(e.seat)} can’t afford the trade` : `${nm(e.seat)} said no to the trade` };
        break;
      case 'tradeClosed':
        head = { seat: e.seat, icon: '🤝', title: 'No one took the trade.' };
        break;
      case 'discard': head = { seat: e.seat, icon: '🗑️', title: `${nm(e.seat)} discarded cards` }; break;
      case 'achieve': head = { seat: e.seat, icon: ACH[e.what] ? ACH[e.what][0] : '🛡️', title: `${nm(e.seat)} ${ACH[e.what] ? ACH[e.what][1] : 'took Largest Army'}` }; break;
      case 'turn':
        if (e.partner) { head = { seat: e.seat, icon: '🤝', title: e.seat === mine ? 'Your partner turn!' : `${nm(e.seat)}’s partner turn` }; subs.push('Build, buy or trade with the bank. No roll.'); }
        else head = { seat: e.seat, icon: '👉', title: e.seat === mine ? 'Your turn!' : `${nm(e.seat)}’s turn` };
        break;
    }
    if (kind !== 'achieve') for (const a of fresh.filter(x => x.k === 'achieve')) subs.push(`${ACH[a.what] ? ACH[a.what][0] : '🛡️'} ${nm(a.seat)} ${ACH[a.what] ? ACH[a.what][1] : 'took Largest Army'}`);
    if (kind !== 'turn' && kind !== 'start' && kind !== 'win') { const tn = fresh.find(x => x.k === 'turn' && x.seat === mine); if (tn) subs.push('Your turn!'); }
    head.sub = subs.filter(Boolean).slice(0, 2).join(' · ');
    head.kind = kind;
    return head;
  }

  function timeoutTitle(e, nm) {
    const who = e.seat === undefined || e.seat === null ? 'Someone' : nm(e.seat);
    const d = e.did || [];
    if (e.kind === 'discard') return 'Time’s up: discards were made automatically';
    if (e.kind === 'setup') return `Time’s up: the bot placed for ${who}`;
    if (e.kind === 'robber') return `Time’s up: the bandit was moved for ${who}`;
    const bits = [];
    if (d.includes('tradeCancelled')) bits.push('trade offer cancelled');
    if (d.includes('tradeMade')) bits.push('accepted trade went through');
    if (d.includes('rolled')) bits.push('dice rolled');
    if (d.includes('discarded')) bits.push('discards made');
    if (d.includes('freeRoads')) bits.push('free roads placed');
    if (d.includes('ended')) bits.push('turn ended');
    return `${who} ran out of time${bits.length ? ': ' + bits.join(', ') : ''}`;
  }

  function showBanner(d, g) {
    const el = $('banner');
    const color = d.seat !== null && d.seat !== undefined && g.players[d.seat] ? g.players[d.seat].color : '#ffd54a';
    el.style.setProperty('--bc', color); el.style.setProperty('--pk', onColorText(color));
    el.innerHTML = `<span class="bn-ico">${d.icon}</span><div class="bn-txt"><b>${enrich(d.title)}</b>${d.sub ? `<small>${enrich(d.sub)}</small>` : ''}</div>`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => el.classList.remove('show'), Math.min(5200, 2300 + (d.title.length + (d.sub || '').length) * 38));
  }
  function showBigDice(e, g) {
    const el = $('bigdice'), sum = e.dice[0] + e.dice[1];
    const color = g.players[e.seat] ? g.players[e.seat].color : '#fff';
    el.style.setProperty('--bc', color); el.style.setProperty('--pk', onColorText(color));
    el.innerHTML = `<div class="bd-row"><span class="die">${FACES[e.dice[0]]}</span><span class="die">${FACES[e.dice[1]]}</span></div><div class="bd-sum${sum === 7 ? ' seven' : ''}">${sum}</div>`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(diceTimer);
    diceTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }
  function addPing(kind, id, color, ms) {
    st.pings = (st.pings || []).filter(p => p.until > Date.now());
    st.pings.push({ kind, id, color, until: Date.now() + ms });
    clearTimeout(pingTimer);
    pingTimer = setTimeout(() => { st.pings = (st.pings || []).filter(p => p.until > Date.now()); if (G()) renderBoard(); }, ms + 60);
  }
  function pingMarkup(geo) {
    const now = Date.now(); let out = '';
    for (const p of st.pings || []) {
      if (p.until <= now) continue;
      if (p.kind === 'v') { const v = geo.vertices[p.id]; if (v) out += `<g class="ping-g"><circle class="ping-core" cx="${v.x * S}" cy="${v.y * S}" r="30" fill="${p.color}"/><circle class="ping" cx="${v.x * S}" cy="${v.y * S}" r="30" stroke="${p.color}"/><circle class="ping p2" cx="${v.x * S}" cy="${v.y * S}" r="30" stroke="#fff"/></g>`; }
      else if (p.kind === 'e') { const ed = geo.edges[p.id]; if (ed) { const [a, b] = ed.v.map(v => geo.vertices[v]); out += `<g class="ping-g"><line class="ping-line" x1="${a.x * S}" y1="${a.y * S}" x2="${b.x * S}" y2="${b.y * S}" stroke="#fff"/><line class="ping-line c" x1="${a.x * S}" y1="${a.y * S}" x2="${b.x * S}" y2="${b.y * S}" stroke="${p.color}"/></g>`; } }
      else if (p.kind === 'h') { const c = geo.hexes[p.id]; if (c) out += `<g class="ping-g"><circle class="ping big" cx="${c.x * S}" cy="${c.y * S}" r="60" stroke="${p.color}"/><circle class="ping big p2" cx="${c.x * S}" cy="${c.y * S}" r="60" stroke="#fff"/></g>`; }
    }
    return out;
  }
  function gainBadge(seat) {
    const x = st.gains && st.gains[seat];
    return x && x.until > Date.now() ? `<span class="gain">${enrich(x.html)}</span>` : '';
  }
  function handPlus(r) {
    const x = st.handGain && st.handGain.until > Date.now() ? st.handGain.res[r] : 0;
    return x ? `<i class="plus">+${x}</i>` : '';
  }
  // Returns true when a banner was shown for these events.
  function announce(fresh, g) {
    const mine = g.me ? g.me.seat : -1;
    for (const e of fresh) {
      const color = (s) => (g.players[s] ? g.players[s].color : '#fff');
      if (e.k === 'build' && e.at !== undefined) addPing(e.piece === 'road' ? 'e' : 'v', e.at, color(e.seat), 2600);
      if (e.k === 'bandit' && e.hex !== undefined) addPing('h', e.hex, color(e.seat), 2600);
      if (e.k === 'gain' && e.got) {
        st.gains = st.gains || {};
        st.gains[e.seat] = { html: gainsOf(e), until: Date.now() + 4200 };
        if (e.seat === mine) st.handGain = { res: e.got, until: Date.now() + 4200 };
      }
    }
    if (fresh.some(e => e.k === 'gain')) {
      clearTimeout(gainTimer);
      gainTimer = setTimeout(() => { if (G()) { renderPlayers(); renderHand(); } }, 4300);
    }
    const roll = fresh.find(e => e.k === 'roll');
    if (roll) showBigDice(roll, g);
    const steal = fresh.find(e => e.k === 'steal' && e.from != null && e.card !== 'monopoly');
    if (steal) playStealAnim(steal.from, steal.to);
    const autoMe = fresh.find(e => e.k === 'tradeDecline' && e.reason === 'cantAfford' && e.seat === mine);
    if (autoMe) toast('Auto-declined: you don’t have ' + (autoMe.lack || 'the cards they want') + '.', true);
    const closed = fresh.find(e => e.k === 'tradeClosed' && e.reason === 'noTakers');
    if (closed && closed.seat === mine) toast('No one took the trade.');
    // Toasts already cover these; hide any leftover banner so it can't peek out beside the toast.
    if (autoMe || (closed && closed.seat === mine)) {
      const el = $('banner');
      if (el) el.classList.remove('show');
      clearTimeout(bannerTimer);
      return true;
    }
    const d = describe(fresh, g);
    if (!d) return false;
    showBanner(d, g);
    return true;
  }
  // One log line. The player's color shows as a thick edge, a tint, a colored buddy badge and a
  // colored name chip. Rolls show the dice; resource gains show each resource's icon and +N,
  // using the same icons as the hand bar.
  function logLine(l, g) {
    const p = l.seat !== null && l.seat !== undefined ? g.players[l.seat] : null;
    const chip = p ? `<span class="lg-name">${esc(p.name)}</span>` : '';
    const rest = (t) => (p && String(t).startsWith(p.name) ? chip + esc(String(t).slice(p.name.length)) : esc(t));
    let body, cls = 'lg';
    if (l.k === 'roll' && Array.isArray(l.dice) && p) {
      const sum = l.dice[0] + l.dice[1];
      cls += ' lg-roll' + (sum === 7 ? ' seven' : '');
      body = `${chip} rolled <span class="lg-dice">${A.die(l.dice[0], 22)}${A.die(l.dice[1], 22)}</span><b class="lg-sum">${sum}</b>`;
    } else if (l.k === 'seven') {
      cls += ' lg-roll seven';
      body = `<span class="lg-dice">${A.die(3, 22)}${A.die(4, 22)}</span>${esc(l.text)}`;
    } else if (l.k === 'gain' && l.got && p) {
      cls += ' lg-gainline';
      body = `${chip} got ` + RES.filter(r => l.got[r]).map(r => `<span class="lg-gain">${A.mark(r, 22)}<b>+${l.got[r]}</b></span>`).join('');
    } else body = rest(l.text);
    const style = p ? ` style="${pcStyle(p.color)}"` : '';
    return `<li class="${cls}${p ? '' : ' sys'}"${style}>${p ? avatarHTML(p.avatar, p.color, 'xs') : ''}<span class="lg-body">${body}</span></li>`;
  }
  function renderSideLog() {
    const g = G(), ul = $('side-log-list');
    if (!ul) return;
    setHTML(ul, g.log.slice().reverse().map(l => logLine(l, g)).join(''));
  }
  // build-cost cheat sheet (shown beside the board on wide screens)
  function paintCosts() {
    const el = $('costs');
    if (!el) return;
    el.innerHTML = costsHTML();
  }
  // The same mode-aware cost chart for the side panel (wide screens) and the 💰 sheet (phones).
  function costsHTML() {
    const g = G();
    const left = g && typeof g.devLeft === 'number' ? g.devLeft : null;
    const row = (icon, name, cost, extra) => `<li><span>${icon} ${name}${extra ? `<small>${extra}</small>` : ''}</span><b>${costText(cost)}</b></li>`;
    let deck = '';
    if (left !== null) {
      const note = left === 0 ? 'Empty' : `${left} left`;
      deck = `<li class="deck-row${left === 0 ? ' empty' : left <= 3 ? ' low' : ''}"><span>🃏 Deck</span><b>${note}</b></li>`;
    }
    return '<h3>Costs</h3><ul>' + row('🛤️', 'Road', COST.road) + (g && g.mode === 'isles' ? row('⛵', 'Boat', COST.ship) : '') + (g && g.mode === 'rivers' ? row('🌉', 'Bridge', { brick: 2, wood: 1 }, '+1 coin') : '') + (g && g.mode === 'rivers' && g.coins && me() ? `<li><span>🪙 Coins</span><b>${g.coins[me().seat]}</b></li>` : '') + (g && g.mode === 'fishing' && g.fish && me() ? `<li><span>🐟 Fish</span><b>${g.fish[me().seat]}</b></li>` : '') + row('🏠', 'Settlement', COST.settlement, '1 point') + row('🏙️', 'City', COST.city, '2 points') + row('🃏', 'Card', COST.dev) + deck + '</ul>';
  }
  function renderDeckBadge() {
    const el = $('dev-deck'), g = G();
    if (!el) return;
    if (!g || g.phase === 'setup' || typeof g.devLeft !== 'number') { el.classList.add('hidden'); return; }
    const n = g.devLeft;
    el.classList.remove('hidden');
    el.classList.toggle('low', n > 0 && n <= 3);
    el.classList.toggle('empty', n === 0);
    el.innerHTML = n === 0 ? '<span class="em">🃏</span><b>Deck empty</b>' : n <= 3 ? `<span class="em">🃏</span><b>${n} left</b>` : `<span class="em">🃏</span><b>${n}</b><small>left</small>`;
    el.setAttribute('aria-label', n === 0 ? 'No development cards left' : `${n} development card${n === 1 ? '' : 's'} left in the deck`);
  }
  function playStealAnim(from, to) {
    const speed = (st.room && st.room.speed) || 'normal';
    const scale = { slow: 1.6, normal: 1, fast: 0.4 }[speed] || 1;
    const grabMs = Math.max(280, Math.round(700 * scale));
    const flyMs = Math.max(420, Math.round(1100 * scale));
    st.stealAnim = { from, to, start: Date.now(), grabMs, flyMs, until: Date.now() + Math.max(grabMs, flyMs) + 80 };
    if (G()) renderBoard();
    const a = document.querySelector('.pchip[data-seat="' + from + '"]');
    const b = document.querySelector('.pchip[data-seat="' + to + '"]');
    const fly = $('steal-fly');
    if (a && b && fly) {
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const x0 = ra.left + ra.width / 2, y0 = ra.top + ra.height / 2;
      const x1 = rb.left + rb.width / 2, y1 = rb.top + rb.height / 2;
      fly.classList.remove('hidden');
      fly.style.left = x0 + 'px';
      fly.style.top = y0 + 'px';
      fly.getAnimations().forEach(x => x.cancel());
      const delay = Math.round(grabMs * 0.28);
      const anim = fly.animate([
        { transform: 'translate(0,0) scale(.55) rotate(-18deg)', opacity: 0 },
        { transform: 'translate(0,-10px) scale(1) rotate(-4deg)', opacity: 1, offset: 0.14 },
        { transform: 'translate(' + ((x1 - x0) * 0.5) + 'px,' + ((y1 - y0) * 0.5 - 48) + 'px) scale(1.08) rotate(8deg)', offset: 0.5 },
        { transform: 'translate(' + (x1 - x0) + 'px,' + (y1 - y0) + 'px) scale(.8) rotate(14deg)', opacity: 1, offset: 0.86 },
        { transform: 'translate(' + (x1 - x0) + 'px,' + (y1 - y0) + 'px) scale(.4)', opacity: 0 },
      ], { duration: flyMs, delay, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'forwards' });
      anim.onfinish = () => { fly.classList.add('hidden'); fly.style.left = ''; fly.style.top = ''; };
    }
    clearTimeout(st.stealTimer);
    st.stealTimer = setTimeout(() => { st.stealAnim = null; const f = $('steal-fly'); if (f) f.classList.add('hidden'); if (G()) renderBoard(); }, Math.max(grabMs, flyMs + Math.round(grabMs * 0.28)) + 80);
  }
  window.__playSteal = playStealAnim; // used by the screenshot harness
  window.__rochAct = (a) => act(a); // browser playtest hook: same socket and server checks as a tap

  // ---------- Speed Mode: lobby picker + server countdown ----------
  const SM_LABEL = { off: 'Off', '60': '60 sec', '120': '2 min', '300': '5 min' };
  const SM_LIMITS = { '60': { partner: 30, discard: 35, robber: 35 }, '120': { partner: 60, discard: 45, robber: 45 }, '300': { partner: 150, discard: 60, robber: 60 } };
  function fmtClock(sec) { sec = Math.max(0, sec); const m = Math.floor(sec / 60), r = sec % 60; return `${m}:${String(r).padStart(2, '0')}`; }
  function fmtLimit(sec) { return sec >= 60 ? `${sec % 60 ? fmtClock(sec) : sec / 60 + ' min'}` : `${sec} sec`; }
  function renderSpeedModeLobby() {
    const r = st.room, host = r.hostId === pid;
    const cur = r.speedMode || 'off';
    document.querySelectorAll('#speed-mode [data-speed-mode]').forEach(b => {
      const v = b.dataset.speedMode;
      b.classList.toggle('on', v === cur); b.setAttribute('aria-pressed', String(v === cur));
      b.disabled = !host;
      b.onclick = host ? () => { if (v !== (st.room.speedMode || 'off')) socket.emit('speedMode', { mode: v }); } : null;
    });
    const L = SM_LIMITS[cur];
    $('sm-sub').textContent = cur === 'off' ? 'Unlimited turns' : `${SM_LABEL[cur]} per turn`;
    const detail = L ? ` Setup placements: ${SM_LABEL[cur]}. Partner turns (5–6 players): ${fmtLimit(L.partner)}. Discards and the bandit after a 7: ${fmtLimit(L.robber)}.` : '';
    $('sm-note').textContent = (host ? '' : 'The host picks. ') + (cur === 'off' ? 'No time limit. Pick a time to give each turn a countdown.' : `When time runs out, the game finishes the turn.${detail}`);
  }

  const BL_TEXT = {
    easy: ['Beginner-friendly', 'Easy bots take it slow: weaker starting spots, fewer trades and builds, and a random bandit.'],
    hard: ['The usual bots', 'Hard is the standard bot: solid builders that always take good spots.'],
    extreme: ['Strong players', 'Extreme bots plan ahead, trade smart, and rob and block whoever is winning.'],
  };
  // Mode explanation lines: {wood} etc. become the game's resource pictures (never emoji).
  const explainLine = (t) => String(t).replace(/\{(wood|brick|sheep|wheat|ore)\}/g, (_, r) => A.mark(r, 17));
  function modeExplainHTML(m, rules, list, host) {
    const lines = (m && m.explain) || [m && m.blurb || ''];
    const on = (list || []).filter(x => rules && rules[x.id]);
    return `<ul class="gx-lines">${lines.map(t => `<li>${explainLine(t)}</li>`).join('')}</ul>` +
      (on.length ? `<ul class="gx-rules">${on.map(x => `<li>${esc(x.emoji)} <b>${esc(x.name)}:</b> ${esc(x.blurb)}</li>`).join('')}</ul>` : '') +
      `<div class="gx-foot">${host === false ? '<span class="gx-host">The host picks the mode.</span>' : ''}<button type="button" class="gx-more" data-mode-info="${esc(m.id)}">❓ What’s this mode?</button></div>`;
  }
  function pauseModeExplainHTML(g) {
    const modes = (st.room && st.room.modes) || [];
    const id = (g && g.mode) || (st.room && st.room.mode) || 'classic';
    const m = modes.find(x => x.id === id);
    if (!m) return '';
    const rules = (g && g.rules) || (st.room && st.room.rules) || {};
    return `<div class="gm-explain pause-explain">${modeExplainHTML(m, rules, (st.room && st.room.ruleList) || [])}</div>`;
  }
  function renderModeExplain(r, m, host, list) {
    const el = $('gm-explain');
    if (!el) return;
    setHTML(el, modeExplainHTML(m, r.rules || {}, list, host));
    el.querySelectorAll('[data-mode-info]').forEach(b => { b.onclick = () => openSheet('modeinfo', { mode: b.dataset.modeInfo }); });
  }
  function modeInfoSheetHTML(close, modeId) {
    const modes = (st.room && st.room.modes) || [];
    const m = modes.find(x => x.id === modeId) || { id: modeId, name: modeId, emoji: '', explain: [] };
    const list = (st.room && st.room.ruleList) || [], rules = (st.room && st.room.rules) || {};
    const how = (m.howto || []).map(([e, t, d]) => `<li>${esc(e)} <b>${esc(t)}:</b> ${esc(d)}</li>`).join('');
    return `${close}<h3>${esc(m.emoji)} ${esc(m.name)}</h3>` +
      `<ul class="gx-lines big">${((m.explain) || [m.blurb || '']).map(t => `<li>${explainLine(t)}</li>`).join('')}</ul>` +
      (how ? `<ul class="gx-how">${how}</ul>` : '') +
      (list.length ? `<h4 class="gx-h4">House rules (any mode)</h4><ul class="gx-rules">${list.map(x => `<li>${esc(x.emoji)} <b>${esc(x.name)}</b>${rules[x.id] ? ' <span class="gx-on">on</span>' : ''}: ${esc(x.blurb)}</li>`).join('')}</ul>` : '') +
      `<button type="button" class="big howto-cta" id="mi-howto">📖 How to play this mode</button>`;
  }
  // ---------- Game Mode: lobby picker (host picks, everyone sees it, locked once the game starts) ----------
  function renderGameModeLobby() {
    const r = st.room, host = r.hostId === pid;
    const modes = r.modes || [{ id: 'classic', name: 'Classic', emoji: '🏝️', short: 'The original island', blurb: '' }];
    const cur = r.mode || 'classic';
    const seg = $('gm-seg');
    if (!seg) return;
    const key = modes.map(m => m.id).join(',');
    if (seg.dataset.key !== key) {
      seg.dataset.key = key;
      setHTML(seg, modes.map(m => `<button class="seg-b" data-game-mode="${esc(m.id)}" type="button">${esc(m.emoji)} ${esc(m.name)}</button>`).join(''));
    }
    seg.querySelectorAll('[data-game-mode]').forEach(b => {
      const v = b.dataset.gameMode;
      b.classList.toggle('on', v === cur); b.setAttribute('aria-pressed', String(v === cur));
      b.disabled = !host;
      b.onclick = host ? () => { if (v !== (st.room.mode || 'classic')) socket.emit('gameMode', { mode: v }); } : null;
    });
    const m = modes.find(x => x.id === cur) || modes[0];
    $('gm-sub').textContent = m.short;
    // house rules: small chips under the mode, any mode
    const rules = r.rules || {}, list = r.ruleList || [];
    
    renderModeExplain(r, m, host, list);
    const row = $('hr-row');
    if (row) {
      setHTML(row, list.map(x => `<button type="button" title="${esc(x.name + ': ' + x.blurb)}" class="hr-chip${rules[x.id] ? ' on' : ''}" data-rule="${esc(x.id)}" aria-pressed="${!!rules[x.id]}"${host ? '' : ' disabled'}>${esc(x.emoji)} ${esc(x.name)}</button>`).join(''));
      row.querySelectorAll('[data-rule]').forEach(b => { b.onclick = host ? () => socket.emit('houseRule', { rule: b.dataset.rule, on: !(st.room.rules || {})[b.dataset.rule] }) : null; });
    }
  }
  function renderBotLevelLobby() {
    const r = st.room, host = r.hostId === pid;
    const cur = r.botLevel || 'hard';
    document.querySelectorAll('#bot-level [data-bot-level]').forEach(b => {
      const v = b.dataset.botLevel;
      b.classList.toggle('on', v === cur); b.setAttribute('aria-pressed', String(v === cur));
      b.disabled = !host;
      b.onclick = host ? () => { if (v !== (st.room.botLevel || 'hard')) socket.emit('botLevel', { level: v }); } : null;
    });
    $('bl-sub').textContent = BL_TEXT[cur][0];
    $('bl-note').textContent = (host ? '' : 'The host picks. ') + BL_TEXT[cur][1];
  }

  let clockTimer = null, clockSkew = 0;
  function turnClock() {
    const g = G();
    const c = g && g.clock;
    if (!g || !c || c.mode === 'off' || !c.active || g.phase === 'over') return null;
    const left = c.frozen && typeof c.frozenLeft === 'number' ? c.frozenLeft : c.active.endsAt - (Date.now() + clockSkew);
    return { c, a: c.active, sec: Math.ceil(left / 1000), left };
  }
  function renderTurnClock() {
    const el = $('turn-clock');
    const t = turnClock();
    if (!t) { el.classList.add('hidden'); el._html = ''; return; }
    const g = G();
    const warn = t.sec <= (t.c.warn || 10);
    const mine = !!myTurn();
    const tag = { setup: 'setup', turn: '', partner: 'partner', discard: 'discard', robber: 'bandit' }[t.a.kind] || '';
    const html = `<span class="tc-ico" aria-hidden="true">⏱️</span><span class="tc-time">${fmtClock(t.sec)}</span>${tag ? `<span class="tc-tag">${tag}</span>` : ''}`;
    if (el._html !== html) { el.innerHTML = html; el._html = html; }
    el.classList.remove('hidden');
    el.classList.toggle('warn', warn);
    el.classList.toggle('mine-warn', warn && (mine || (t.a.kind === 'discard' && g.waiting && me() && g.waiting.includes(me().seat))));
    const paused = t.c.paused ? ` · turn clock paused at ${fmtClock(Math.ceil(t.c.paused.remaining / 1000))}` : '';
    el.title = `Speed Mode ${SM_LABEL[t.c.mode]}${paused}`;
    el.setAttribute('aria-label', `${fmtClock(t.sec)} left`);
  }

  // ---------- lobby ----------
  function renderLobby() {
    const r = st.room, host = r.hostId === pid;
    $('room-code').textContent = r.code;
    $('qr').src = `/qr/${r.code}.svg`;
    $('seat-list').innerHTML = r.seats.map((s, i) => `<li style="--pc:${s.color}">${avatarHTML(s.avatar, s.color, 'sm')}<span class="sname">${esc(s.name)}${s.id === pid ? ' (you)' : ''}${s.id === r.hostId ? ' 👑' : ''}</span>` +
      `${s.bot ? '<span class="pill">bot</span>' : s.connected ? '' : '<span class="pill warn">offline</span>'}` +
      `${(host && s.id !== r.hostId) || (!host && s.id === pid) ? `<button class="x" data-seat="${i}" aria-label="Remove">✕</button>` : ''}</li>`).join('') +
      Array.from({ length: Math.max(0, (r.seats.length >= 4 ? MAX_SEATS : 4) - r.seats.length) }, () => '<li class="empty">Open seat</li>').join('');
    $('seat-list').querySelectorAll('button.x').forEach(b => { b.onclick = () => socket.emit('removeSeat', { seat: Number(b.dataset.seat) }); });
    $('host-tools').classList.toggle('hidden', !host);
    // short laptops get the compact lobby too, so Speed Mode + Bot difficulty fit without scrolling
    $('lobby').classList.toggle('many', r.seats.length >= 5 || (window.matchMedia && window.matchMedia('(min-width: 900px) and (min-height: 540px) and (max-height: 860px)').matches));
    // On a wide screen the buddy picker sits under the QR code so the player list and Start stay on screen.
    // Phones keep the single column; the lobby scrolls if it still does not fit, starting at the room code.
    const wide = window.matchMedia && window.matchMedia('(min-width: 900px) and (min-height: 540px)').matches;
    const bud = $('buddy'), sm = $('speed-mode'), bl = $('bot-level'), left = document.querySelector('.lc-left'), right = document.querySelector('.lc-right');
    if (bud && left && right) {
      const want = wide ? left : right;
      if (bud.parentNode !== want) { if (want === left) left.appendChild(bud); else right.insertBefore(bud, right.firstChild); }
    }
    // Speed Mode rides under the QR code on a wide screen (right column keeps Start and Leave on screen),
    // and sits above the host buttons on a phone so nobody has to scroll for it.
    const adv = $('lobby-advanced');
    if (adv && left && right) {
      if (wide) { if (adv.parentNode !== left) left.appendChild(adv); }
      else { if (adv.nextElementSibling !== $('host-tools')) right.insertBefore(adv, $('host-tools')); }
    } else if (sm && left && right) {
      if (wide) { if (sm.parentNode !== left) left.appendChild(sm); if (bl && bl.parentNode !== left) left.appendChild(bl); }
      else {
        if (sm.nextElementSibling !== $('host-tools')) right.insertBefore(sm, $('host-tools'));
        if (bl && bl.nextElementSibling !== $('host-tools')) right.insertBefore(bl, $('host-tools'));
      }
    }
    renderBuddyPicker(r);
    $('btn-bot').disabled = r.seats.length >= MAX_SEATS;
    $('btn-start').disabled = r.seats.length < 3;
    const n = r.seats.length;
    let island = n >= 5 ? `Big island for ${n}: 30 tiles, and partner turns so nobody waits long.` : n >= 3 ? `Classic island for ${n}. Add a 5th or 6th seat for the big island.` : '';
    if ((r.mode || 'classic') === 'isles' && n >= 3) island = n >= 5 ? `Island Hopper for ${n}: a big sea with 5 outer islands, and partner turns.` : `Island Hopper for ${n}: home island plus 4 outer islands.`;
    $('lobby-note').textContent = host ? (n < 3 ? 'You need 3 to 6 players. Invite family or add a bot.' : 'Ready when you are. ' + island) : (n >= 3 ? island + ' ' : '') + 'Waiting for the host to start.';
    renderSpeedModeLobby();
    renderBotLevelLobby();
    renderGameModeLobby();
    updateLobbyAdvPill();
  }

  function updateLobbyAdvPill() {
    const pill = $('lobby-adv-pill'), r = st.room;
    if (!pill || !r) return;
    const smMap = { off: 'Off', 60: '60s', 120: '2m', 300: '5m' };
    const smVal = r.speedMode ? (smMap[String(r.speedMode)] || String(r.speedMode) + 's') : 'Off';
    const bl = (r.botLevel || 'hard');
    const blVal = bl[0].toUpperCase() + bl.slice(1);
    pill.textContent = `Speed: ${smVal} · Bots: ${blVal}`;
  }

    function renderBuddyPicker(r) {
    const mineSeat = r.seats.find(s => s.id === pid);
    const card = $('buddy');
    if (!card) return;
    card.classList.toggle('hidden', !mineSeat);
    if (!mineSeat) return;
    const cur = { avatar: mineSeat.avatar, color: mineSeat.color };
    $('avatar-preview').innerHTML = esc(cur.avatar);
    $('avatar-preview').style.background = cur.color;
    setHTML($('emoji-picker'), AVATARS.map(e => `<button type="button" class="${e === cur.avatar ? 'sel' : ''}" data-e="${e}" aria-label="character ${e}" aria-pressed="${e === cur.avatar}">${e}</button>`).join(''));
    setHTML($('color-picker'), SEAT_COLORS.map(([c, name]) => {
      const owner = r.seats.find(s => s.color === c);
      const taken = owner && owner.id !== pid;
      return `<button type="button" class="${c === cur.color ? 'sel' : ''}${taken ? ' taken' : ''}" data-c="${c}" style="background:${c}"${taken ? ' disabled' : ''} aria-label="${name}${taken ? ' (taken)' : ''}">${taken ? avatarHTML(owner.avatar, c, 'xs') : ''}</button>`;
    }).join(''));
  }
  function chooseBuddy(next) {
    if (next.avatar) buddy.avatar = next.avatar;
    if (next.color) buddy.color = next.color;
    saveBuddy();
    socket.emit('setAvatar', { avatar: buddy.avatar, color: buddy.color || undefined });
  }
  $('emoji-picker').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) chooseBuddy({ avatar: b.dataset.e }); });
  $('color-picker').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) chooseBuddy({ color: b.dataset.c }); });
  $('avatar-preview').addEventListener('click', () => {
    const r = st.room, free = r ? SEAT_COLORS.filter(([c]) => !r.seats.some(s => s.color === c && s.id !== pid)) : SEAT_COLORS;
    chooseBuddy({ avatar: pickOne(AVATARS), color: pickOne(free)[0] });
  });

  // ---------- helpers ----------
  const G = () => st.game;
  const me = () => G() && G().me;
  const myTurn = () => G() && me() && G().current === me().seat && G().phase !== 'over';
  const has = (cost) => me() && Object.entries(cost).every(([r, n]) => me().hand[r] >= n);
  const needText = (cost) => { const m = me(); if (!m) return ''; const miss = Object.entries(cost).filter(([r, n]) => m.hand[r] < n).map(([r, n]) => `${n - m.hand[r]} more ${r}`); return miss.length ? 'Need ' + miss.join(', ') : ''; };
  const pname = (seat) => { const p = G().players[seat]; return p ? esc(p.name) : '?'; };
  const bundleText = (b) => RES.filter(r => b[r]).map(r => `${b[r]} {{${r}}}`).join(' ');
  const act = (a) => socket.emit('act', a);
  // Only touch the DOM when markup really changed, so a tap that is mid-press doesn't lose its button
  // when a bot move arrives.
  function setHTML(el, html) { if (el._html === html) return false; el._html = html; el.innerHTML = html; return true; }

  let toastTimer = null;
  function toast(msg, bad) {
    const t = $('toast');
    t.innerHTML = enrich(msg); t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = 'toast'; }, bad ? 3200 : 2600);
    if (!G() || $('game').classList.contains('hidden')) {
      // home/lobby: fall back to a simple alert-ish banner
      let h = document.querySelector('.home-toast');
      if (!h) { h = document.createElement('div'); h.className = 'home-toast'; document.body.appendChild(h); }
      h.innerHTML = enrich(msg); h.classList.add('show'); setTimeout(() => h.classList.remove('show'), 2800);
    }
  }

  // ---------- board render ----------
  function renderBoard() {
    const g = G(), geo = st.geo, svg = $('board');
    svg.dataset.layout = geo.layout || 'classic';
    const key = JSON.stringify(g.board);
    if (key !== st.boardKey) { st.boardKey = key; st.vb = null; }
    renderSea();
    let out = '';
    const isles = g.mode === 'isles';
    if (!isles) out += `<polygon points="${islandOutline()}" fill="#ecd9a3" stroke="#d6bd7c" stroke-width="6"/>`;
    else {
      // Island Hopper: open sea inside a soft frame, and a sand beach around every island tile
      out += `<polygon points="${islandOutline()}" fill="#7cc3d6" stroke="#5aa9c0" stroke-width="6" opacity=".55"/>`;
      g.board.hexes.forEach((h, i) => { if (h.res !== 'sea') { const c = geo.hexes[i]; out += `<polygon points="${A.hexPoints(c.x * S, c.y * S, S + 12)}" fill="#ecd9a3" stroke="#d6bd7c" stroke-width="4"/>`; } });
    }
    // tiles
    const rolled = g.dice ? g.dice[0] + g.dice[1] : 0;
    let wasFog = st.fogSeen || new Set();
    const nowFog = new Set();
    g.board.hexes.forEach((h, i) => { if (h.hidden) nowFog.add(i); });
    if (nowFog.size > wasFog.size) wasFog = new Set(); // a new Blind Mode game started: no reveal animation
    st.fogSeen = nowFog;
    g.board.hexes.forEach((h, i) => {
      const c = geo.hexes[i], cx = c.x * S, cy = c.y * S;
      const pickable = st.mode === 'robber' && i !== g.robber && i !== g.pirate && !((g.legal && g.legal.robberBlocked) || []).includes(i) && !((g.legal && g.legal.robberFog) || []).includes(i);
      if (h.hidden) {
        // Blind Mode: face-down land tile under illustrated mist, with a mystery ?
        out += '<g class="tile fog" data-k="h" data-id="' + i + '"><polygon points="' + A.hexPoints(cx, cy, S - 3) + '" fill="#b9c6cf" stroke="#f3e2b3" stroke-width="6"/>' +
          '<polygon points="' + A.hexPoints(cx, cy, S - 12) + '" fill="#cdd8de" opacity=".9"/>' +
          '<g class="fog-mist" opacity=".95"><ellipse cx="' + (cx - 26) + '" cy="' + (cy + 20) + '" rx="40" ry="15" fill="#eef3f5"/><ellipse cx="' + (cx + 24) + '" cy="' + (cy + 26) + '" rx="38" ry="14" fill="#f6f9fa"/>' +
          '<ellipse cx="' + (cx + 4) + '" cy="' + (cy - 34) + '" rx="34" ry="12" fill="#e6edf0"/><ellipse cx="' + (cx - 34) + '" cy="' + (cy - 14) + '" rx="22" ry="9" fill="#f6f9fa" opacity=".8"/></g>' +
          '<circle cx="' + cx + '" cy="' + cy + '" r="27" fill="#fbf1d6" stroke="#6b4f2a" stroke-width="3" stroke-dasharray="6 5"/>' +
          '<text x="' + cx + '" y="' + (cy + 13) + '" text-anchor="middle" font-size="40" font-weight="900" fill="#6b4f2a">?</text></g>';
        return;
      }
      const lift = wasFog.has(i) ? ' fog-lift' : '';
      if (h.res === 'lake') {
        out += `<g class="tile lake${pickable ? ' pick' : ''}${st.sel && st.sel.kind === 'h' && st.sel.id === i ? ' sel' : ''}" data-k="h" data-id="${i}"><polygon points="${A.hexPoints(cx, cy, S - 3)}" fill="#e3cd93" stroke="#f3e2b3" stroke-width="6"/>` +
          `<ellipse cx="${cx}" cy="${cy - 8}" rx="${S * 0.6}" ry="${S * 0.42}" fill="#4fa3c4" stroke="#2f7f9e" stroke-width="4"/>${fishIcon(cx - 4, cy - 24, 1)}` +
          `<rect x="${cx - 52}" y="${cy + 2}" width="104" height="30" rx="15" fill="#fffaf0" stroke="#2f7f9e" stroke-width="3"/>` +
          `<text x="${cx}" y="${cy + 24}" text-anchor="middle" class="lake-nums" font-size="20" font-weight="900" fill="#1d2b36">2·3·11·12</text></g>`;
        return;
      }
      if (h.res === 'sea') {
        out += `<g class="tile sea${pickable ? ' pick' : ''}${st.sel && st.sel.kind === 'h' && st.sel.id === i ? ' sel' : ''}" data-k="h" data-id="${i}"><polygon points="${A.hexPoints(cx, cy, S - 3)}" fill="#5eb0c9" stroke="#8fd0e0" stroke-width="3" opacity=".9"/>` +
          `<path d="M${cx - 30} ${cy + 6} q15 -12 30 0 t30 0" fill="none" stroke="#bfe6f0" stroke-width="5" stroke-linecap="round" opacity=".7"/></g>`;
        return;
      }
      out += `<g class="tile${lift}${pickable ? ' pick' : ''}${st.sel && st.sel.kind === 'h' && st.sel.id === i ? ' sel' : ''}${h.num === rolled && st.flash && i !== g.robber ? ' hit' : ''}" data-k="h" data-id="${i}">` +
        `<polygon points="${A.hexPoints(cx, cy, S - 3)}" fill="${A.COLORS[h.res]}" stroke="#f3e2b3" stroke-width="6"/>${A.deco(h.res, cx, cy)}` +
        (h.num ? A.token(cx, cy, h.num) : '') + '</g>';
    });
    // roads
    for (const [e, owner] of Object.entries(g.roads)) {
      const [a, b] = geo.edges[e].v.map(v => geo.vertices[v]);
      const color = g.players[owner].color;
      out += roadLine(a, b, color, '');
    }
    // the river (River Bridges): a wide blue ribbon along its edges, under roads and bridges
    if (g.board.river) {
      const path = [];
      g.board.river.forEach((e, k) => {
        const [va, vb] = geo.edges[e].v;
        if (!k) { const nx = g.board.river[1]; const first = nx !== undefined && geo.edges[nx].v.includes(va) ? vb : va; path.push(first, first === va ? vb : va); }
        else { const last = path[path.length - 1]; path.push(va === last ? vb : va); }
      });
      const d = path.map((v, k) => `${k ? 'L' : 'M'}${geo.vertices[v].x * S} ${geo.vertices[v].y * S}`).join(' ');
      out += `<path d="${d}" fill="none" stroke="#2f7f9e" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#6cc3e0" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#bfe9f5" stroke-width="3" stroke-dasharray="10 16"/>`;
    }
    // fishing spots (Fishing Village): a buoy in the sea off a coast edge with its number
    for (const f of (g.board.fishing || [])) {
      const a = geo.vertices[f.v[0]], b = geo.vertices[f.v[1]];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, len = Math.hypot(mx, my) || 1;
      const px = (mx + mx / len * 0.6) * S, py = (my + my / len * 0.6) * S;
      out += `<g class="fishspot" pointer-events="none"><line x1="${a.x * S}" y1="${a.y * S}" x2="${px}" y2="${py}" stroke="#2f7f9e" stroke-width="4" stroke-dasharray="3 7"/><line x1="${b.x * S}" y1="${b.y * S}" x2="${px}" y2="${py}" stroke="#2f7f9e" stroke-width="4" stroke-dasharray="3 7"/>` +
        `<circle cx="${px}" cy="${py}" r="34" fill="#e9f6fb" stroke="#2f7f9e" stroke-width="4"/>${fishIcon(px, py - 10, 0.75)}<text x="${px}" y="${py + 24}" text-anchor="middle" font-size="22" font-weight="900" fill="${f.num === 6 || f.num === 8 ? '#c21828' : '#1d2b36'}">${f.num}</text></g>`;
    }
    // ports (after the tiles and fishing buoys, so nothing covers a harbor badge)
    for (const p of g.board.ports) {
      const a = geo.vertices[p.v[0]], b = geo.vertices[p.v[1]];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, len = Math.hypot(mx, my);
      const ox = p.out ? p.out[0] : mx / len, oy = p.out ? p.out[1] : my / len;
      let off = 0.62;
      if (g.mode === 'isles') {
        // Island Hopper: keep the badge in the water right off the coast (the sand rim), not in the
        // middle of the sea hex: at most halfway from the coast edge to the sea hex center.
        let lim = 0.4;
        for (const hi of (p.edge !== undefined && geo.edges[p.edge] && geo.edges[p.edge].hexes) || []) {
          const c = geo.hexes[hi]; if (!c) continue;
          if ((geo.land && geo.land[hi]) || (g.board.hexes[hi] && g.board.hexes[hi].res !== 'sea')) continue;
          const d = ((c.x - mx) * ox + (c.y - my) * oy) * 0.55;
          if (d > 0.05) lim = Math.min(lim, d);
        }
        off = lim;
      }
      const px = (mx + ox * off) * S, py = (my + oy * off) * S;
      out += `<line x1="${a.x * S}" y1="${a.y * S}" x2="${px}" y2="${py}" class="pier"/><line x1="${b.x * S}" y1="${b.y * S}" x2="${px}" y2="${py}" class="pier"/>`;
      out += `<g class="port"><circle cx="${px}" cy="${py}" r="33"/><text x="${px}" y="${py - 8}" text-anchor="middle" class="port-ratio">${p.type === 'any' ? '3:1' : '2:1'}</text>` +
        A.markGroup(p.type === 'any' ? 'any' : p.type, px, py + 16, 22) + '</g>';
    }
    // boats (Island Hopper)
    for (const [e, owner] of Object.entries(g.ships || {})) out += boatMark(geo, Number(e), g.players[owner].color, '');
    // buildings
    for (const [v, b] of Object.entries(g.buildings)) {
      const p = geo.vertices[v], color = g.players[b.owner].color;
      out += b.type === 'city' ? A.city(p.x * S, p.y * S, color) : A.settlement(p.x * S, p.y * S, color);
    }
    // pings on what just happened (new road/settlement/city, bandit move), in the mover's color
    out += pingMarkup(geo);
    // bandit
    if (g.robber !== null && g.robber !== undefined && geo.hexes[g.robber] && g.board.hexes[g.robber]) { const c = geo.hexes[g.robber];
      const grabbing = st.stealAnim && st.stealAnim.until > Date.now();
      const delay = grabbing ? Math.min(0, st.stealAnim.start - Date.now()) : 0;
      const grab = grabbing ? ` class="bandit-grab" style="--grab-ms:${st.stealAnim.grabMs}ms;animation-delay:${delay}ms"` : '';
      out += `<g${grab}>` + (g.board.hexes[g.robber].num ? `<g transform="translate(${c.x * S + 57},${c.y * S + 4}) scale(0.85)">${A.bandit(0, 0)}</g>` : A.bandit(c.x * S, c.y * S - 4)) + '</g>'; }
    // pirate (Island Hopper)
    if (isles && g.pirate !== null && g.pirate !== undefined) { const c = geo.hexes[g.pirate]; out += pirateMark(c.x * S, c.y * S); }
    // highlights
    const L = g.legal || {};
    const edgeList = st.mode === 'road' ? (L.roads || []) : st.mode === 'setupRoad' ? (L.roads || []).concat(L.setupShips || []) : st.mode === 'freeRoad' ? (L.roads || []).concat(L.ships || [])
      : st.mode === 'ship' ? (L.ships || []) : st.mode === 'moveFrom' ? Object.keys(L.shipMoves || {}).map(Number) : st.mode === 'moveTo' && st.moveFrom !== undefined ? ((L.shipMoves || {})[st.moveFrom] || []) : null;
    if (edgeList) {
      for (const e of edgeList) {
        const [a, b] = geo.edges[e].v.map(v => geo.vertices[v]);
        const sel = st.sel && st.sel.kind === 'e' && st.sel.id === e;
        out += sel ? roadLine(a, b, g.players[me().seat].color, ' ghost') : '';
        const mx = (a.x + b.x) / 2 * S, my = (a.y + b.y) / 2 * S;
        const k = 0.22, x1 = (a.x + (b.x - a.x) * k) * S, y1 = (a.y + (b.y - a.y) * k) * S, x2 = (b.x + (a.x - b.x) * k) * S, y2 = (b.y + (a.y - b.y) * k) * S;
        out += `<g class="hit-e${sel ? ' sel' : ''}" data-k="e" data-id="${e}"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="e-out"/><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="e-glow"/>` +
          `<circle cx="${mx}" cy="${my}" r="12" class="e-dot"/><circle cx="${mx}" cy="${my}" r="30" class="e-hit"/></g>`;
      }
    }
    if (st.mode === 'settlement' || st.mode === 'setupSettlement' || st.mode === 'city') {
      const list = st.mode === 'city' ? (L.cities || []) : (L.settlements || []);
      for (const v of list) {
        const p = geo.vertices[v];
        const sel = st.sel && st.sel.kind === 'v' && st.sel.id === v;
        if (sel) out += st.mode === 'city' ? A.city(p.x * S, p.y * S, g.players[me().seat].color) : A.settlement(p.x * S, p.y * S, g.players[me().seat].color);
        out += `<g class="hit-v${sel ? ' sel' : ''}" data-k="v" data-id="${v}"><circle cx="${p.x * S}" cy="${p.y * S}" r="17" class="v-dot"/><circle cx="${p.x * S}" cy="${p.y * S}" r="34" class="v-hit"/></g>`;
      }
    }
    setHTML(svg, out);
    if (!st.vb) fitBoard();
    applyVB();
    renderLife();
  }
  // A small boat on a sea edge: hull in the player's color, white sail, outlined so it reads on water.
  const FISH = [['lake', 2, '🏞️ Bandit to the lake'], ['steal', 3, '🫳 Steal a card'], ['resource', 4, '🎁 Any resource'], ['road', 5, '🛤️ Free road'], ['dev', 7, '🃏 Development card']];
  function fishOpts(g, L) {
    const have = (g.fish && me()) ? g.fish[me().seat] : 0, ok = L.fish || [];
    const boot = (L.bootTo || []).length ? `<div class="fish-head">👢 You have the old boot (you need 1 more point). Pass it to:</div><div class="fish-grid">` + L.bootTo.map(s => `<button class="buildopt" data-boot="${s}"><span class="bl">${pname(s)}</span></button>`).join('') + '</div>' : '';
    return `<div class="fish-head">🐟 Fish: <b>${have}</b></div><div class="fish-grid">` + FISH.map(([k, c, label]) => `<button class="buildopt fishopt" data-fish="${k}"${ok.includes(k) ? '' : ' disabled'}><span class="bl">${label}</span><span class="bc">${c} 🐟</span></button>`).join('') + '</div>' + boot;
  }
  function modeName(g) { const m = ((st.room && st.room.modes) || []).find(x => x.id === (g && g.mode)); return m ? m.name : 'Classic'; }
  function mapLabel(g) {
    const lay = (g && g.layout) || 'classic';
    return { classic: 'Classic island', big: 'Big island', isles: 'Island sea', isles6: 'Big island sea' }[lay] || 'Classic island';
  }
  function mapNote(g) {
    const lay = (g && g.layout) || 'classic', n = g ? g.players.length : 4;
    return { classic: `19 tiles for ${n} players`, big: `30 tiles and partner turns for ${n} players`, isles: `Home island + 4 outer islands for ${n} players`, isles6: `Home island + 5 outer islands and partner turns for ${n} players` }[lay] || '';
  }
  function rulesRow(g) {
    const R = (g && g.rules) || {};
    const on = [R.harborBoss && 'Harbor Boss', R.gentleBandit && 'Gentle Bandit', R.quickStart && 'Quick Start', R.blind && 'Blind Mode'].filter(Boolean);
    return `<div class="snd-row"><div>House rules<small>Set by the host in the lobby</small></div><b>${esc(on.length ? on.join(', ') : 'None')}</b></div>`;
  }
  function boatMark(geo, e, color, cls) {
    const [a, b] = geo.edges[e].v.map(v => geo.vertices[v]);
    const mx = (a.x + b.x) / 2 * S, my = (a.y + b.y) / 2 * S;
    const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    const rot = ang > 90 ? ang - 180 : ang < -90 ? ang + 180 : ang;
    // a wake along the whole edge (so a boat line reads as a route), then a big boat, kept upright
    // the big 6-seat sea is drawn smaller on a phone, so its boats are bigger still
    const k = geo.layout === 'isles6' ? 2.15 : 1.6;
    return `<g class="boat${cls ? ' ' + cls : ''}"><g transform="translate(${mx} ${my}) rotate(${rot})"><line x1="${-S / 2 + 6}" y1="0" x2="${S / 2 - 6}" y2="0" stroke="${color}" stroke-width="10" stroke-dasharray="6 10" stroke-linecap="round" opacity=".85"/></g>` +
      `<g transform="translate(${mx} ${my - 4}) scale(${k})"><path d="M-24 2 L24 2 L15 15 L-15 15 Z" fill="${color}" stroke="#1d2b36" stroke-width="2.6" stroke-linejoin="round"/>` +
      `<line x1="0" y1="2" x2="0" y2="-24" stroke="#1d2b36" stroke-width="2.6"/><path d="M2 -22 L18 -1 L2 -1 Z" fill="#fff" stroke="#1d2b36" stroke-width="2.2" stroke-linejoin="round"/></g></g>`;
  }
  function fishIcon(x, y, k) {
    return `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-18 0 C-10 -12 10 -12 16 0 C10 12 -10 12 -18 0 Z" fill="#f59e3a" stroke="#1d2b36" stroke-width="3"/><path d="M16 0 L28 -9 L28 9 Z" fill="#f59e3a" stroke="#1d2b36" stroke-width="3" stroke-linejoin="round"/><circle cx="-8" cy="-3" r="2.6" fill="#1d2b36"/></g>`;
  }
  function pirateMark(x, y) {
    return `<g class="pirate" pointer-events="none" transform="translate(${x} ${y - 6})"><ellipse cx="0" cy="34" rx="40" ry="8" fill="#000" opacity=".18"/>` +
      `<path d="M-38 6 L38 6 L26 30 L-26 30 Z" fill="#2b2b33" stroke="#0e0e12" stroke-width="4" stroke-linejoin="round"/>` +
      `<line x1="0" y1="6" x2="0" y2="-40" stroke="#0e0e12" stroke-width="4"/><path d="M3 -38 L32 -6 L3 -6 Z" fill="#2b2b33" stroke="#0e0e12" stroke-width="3" stroke-linejoin="round"/>` +
      `<circle cx="14" cy="-16" r="6" fill="#fff"/><circle cx="12" cy="-17" r="1.6" fill="#2b2b33"/><circle cx="16" cy="-17" r="1.6" fill="#2b2b33"/></g>`;
  }
  function roadLine(a, b, color, cls) {
    // Full length to the vertices, round caps so same-color roads read as one continuous path.
    // Body color is the exact player hex (same as the house). every color has its own center-line pattern.
    return A.road(a.x * S, a.y * S, b.x * S, b.y * S, color, cls || '');
  }
  function renderSea() {
    const el = $('board-fx'), wrap = $('board-wrap');
    if (!el || !wrap) return;
    // The sea is one flat color, identical to the page, so there is no edge or
    // seam at any zoom or pan. Waves are scattered over every part of the ocean
    // the board can reach (computed from this screen's size) and redrawn only if
    // a resize or rotation makes more ocean reachable.
    const r = wrap.getBoundingClientRect();
    const rw = Math.max(200, Math.round(r.width)), rh = Math.max(200, Math.round(r.height));
    // The board area changes height a little (hint bars, banners), and that changes how much
    // water a zoomed-out view shows, so cover a fifth less and a third more than right now.
    const need = { x0: 0, x1: 0, y0: 0, y1: 0 };
    for (const f of [0.8, 1, 1.35]) {
      const b = WAVE.reachableBounds(rw, Math.max(200, Math.round(rh * f)), st.geo);
      need.x0 = Math.min(need.x0, b.x0); need.x1 = Math.max(need.x1, b.x1);
      need.y0 = Math.min(need.y0, b.y0); need.y1 = Math.max(need.y1, b.y1);
    }
    const have = el._bounds;
    const portKey = (st.geo && st.geo.layout || 'classic') + JSON.stringify((G().board.ports || []).map(p => p.v));
    if (have && el._portKey === portKey && have.x1 >= need.x1 - 1 && have.y1 >= need.y1 - 1) return;
    el._bounds = need; el._portKey = portKey;
    let out = '<defs><g id="wv">' + A.wave() + '</g></defs>';
    out += `<polygon points="${islandOutline(5.35)}" fill="#5eb0c9" opacity=".4"/>`;
    // Identical 3-crest symbols, all upright and curling right. Placement is
    // computed from each motif's swept bounding box (stroke, wobble, and the
    // bob) so no two waves overlap, with a gap of at least 15% of the motif
    // height, and so they stay off the sand, ports, piers, tokens, and the
    // robber. The three bob groups move every wave in them by the same few
    // units, so the whole ocean costs three animations, not hundreds.
    const spots = WAVE.placeOcean(st.geo, G().board.ports, need);
    const groups = { '': '', w2: '', w3: '' };
    for (const s of spots) groups[s.cls] += `<use class="wave" href="#wv" transform="translate(${s.x},${s.y})"/>`;
    for (const cls of ['', 'w2', 'w3']) out += `<g class="bob${cls ? ' ' + cls : ''}" pointer-events="none">${groups[cls]}</g>`;
    el.innerHTML = out;
  }
  function hexesAtVertex(v) {
    const out = [];
    (st.geo.hexes || []).forEach((h, i) => { if (h.vertices && h.vertices.indexOf(v) !== -1) out.push(i); });
    return out;
  }
  function renderLife() {
    const el = $('board-life'), g = G(), geo = st.geo;
    if (!el || !g || !geo) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const key = JSON.stringify({ b: g.buildings, r: g.roads, c: g.players.map(p => p.color), m: reduce });
    if (el._key === key) return;
    el._key = key;
    const JOB = { wheat: 'farm', ore: 'mine', wood: 'chop', sheep: 'herd', brick: 'dig' };
    const MAX = 22;
    const work = [];
    for (const [vs, b] of Object.entries(g.buildings || {})) {
      const v = Number(vs);
      const vert = geo.vertices[v];
      if (!vert) continue;
      const hexes = hexesAtVertex(v);
      const jobs = [];
      for (const hi of hexes) {
        const res = g.board.hexes[hi] && g.board.hexes[hi].res;
        if (JOB[res] && hi !== g.robber) jobs.push({ hi, job: JOB[res] });
      }
      if (!jobs.length) {
        for (const hi of hexes) {
          const res = g.board.hexes[hi] && g.board.hexes[hi].res;
          if (JOB[res]) jobs.push({ hi, job: JOB[res] });
        }
      }
      const n = b.type === 'city' ? 2 : 1;
      const color = g.players[b.owner] ? g.players[b.owner].color : '#333';
      for (let slot = 0; slot < n; slot++) {
        const pick = jobs[slot % Math.max(1, jobs.length)] || { hi: hexes[0], job: 'walk' };
        const hx = geo.hexes[pick.hi];
        if (!hx) continue;
        const ang = Math.atan2(hx.y - vert.y, hx.x - vert.x);
        const spread = (slot - (n - 1) / 2) * 0.7;
        const d = 32;
        const x = vert.x * S + Math.cos(ang + spread) * d;
        const y = vert.y * S + Math.sin(ang + spread) * d;
        work.push({ type: 'work', x, y, color, job: pick.job || 'walk', seed: v * 10 + slot });
      }
    }
    const walkers = [];
    const roadsByOwner = {};
    for (const [e, owner] of Object.entries(g.roads || {})) {
      (roadsByOwner[owner] = roadsByOwner[owner] || []).push(Number(e));
    }
    for (const [owner, eds] of Object.entries(roadsByOwner)) {
      const ei = eds[Number(owner) % eds.length];
      const ed = geo.edges[ei];
      if (!ed) continue;
      const a = geo.vertices[ed.v[0]], b = geo.vertices[ed.v[1]];
      const color = g.players[owner] ? g.players[owner].color : '#333';
      walkers.push({ type: 'walk', a, b, color, seed: Number(owner) * 13 + ei });
    }
    const list = work.concat(walkers).slice(0, MAX);
    let out = '';
    for (const it of list) {
      if (it.type !== 'walk') { out += A.villager(it.x, it.y, it.color, it.job, it.seed); continue; }
      const x1 = it.a.x * S, y1 = it.a.y * S, x2 = it.b.x * S, y2 = it.b.y * S;
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
      const ox = -dy / len * 16, oy = dx / len * 16;
      if (reduce) { out += A.villager(x1 + ox + dx / 2, y1 + oy + dy / 2, it.color, 'walk', it.seed); continue; }
      const path = 'M' + (x1 + ox).toFixed(1) + ',' + (y1 + oy).toFixed(1) + ' L' + (x2 + ox).toFixed(1) + ',' + (y2 + oy).toFixed(1) + ' L' + (x1 + ox).toFixed(1) + ',' + (y1 + oy).toFixed(1);
      const fig = A.villager(0, 0, it.color, 'walk', it.seed).replace(/ transform="translate\([^"]+\)"/, '');
      out += '<g pointer-events="none">' + fig + '<animateMotion dur="' + (4.2 + (it.seed % 8) * 0.2) + 's" repeatCount="indefinite" path="' + path + '"/></g>';
    }
    el.innerHTML = out;
  }
  // r is the classic radius in tiles (5.05 = the sand). The big island uses the same margins.
  function islandOutline(r) {
    const lay = WAVE.layoutOf(st.geo);
    if (lay.name === 'classic') {
      const rad = (r || 5.05) * S;
      const pts = [];
      for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i); pts.push(`${(Math.cos(a) * rad).toFixed(0)},${(Math.sin(a) * rad).toFixed(0)}`); }
      return pts.join(' ');
    }
    const shape = WAVE.grow(lay.sand, ((r || 5.05) - 5.05) * S);
    return WAVE.hexVertices(shape).map(p => `${p.x.toFixed(0)},${p.y.toFixed(0)}`).join(' ');
  }

  // ---------- pan & pinch ----------
  const svg = $('board');
  function fitBoard() {
    st.fit = { ...WAVE.layoutOf(st.geo).fit };
    // Island maps on a phone: fit the land (islands), not the whole sea frame, so tiles stay big enough to tap
    const wrap = $('board-wrap'), g = G();
    if (st.geo && st.geo.land && wrap && g && g.mode === 'isles') {
      const r = wrap.getBoundingClientRect();
      if (r.width && r.width < 700) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        const six = st.geo.layout === 'isles6' && st.geo.island; // 6 seats: zoom to the home island, pan to the rest
        st.geo.hexes.forEach((h, i) => { if (!st.geo.land[i] || (six && st.geo.island[i] !== 0)) return; x0 = Math.min(x0, h.x); x1 = Math.max(x1, h.x); y0 = Math.min(y0, h.y); y1 = Math.max(y1, h.y); });
        const m = six ? 1.6 : 1.25;
        st.fit = { x: (x0 - m) * S, y: (y0 - m) * S, w: (x1 - x0 + 2 * m) * S, h: (y1 - y0 + 2 * m) * S };
      }
    }
    st.vb = { ...st.fit };
  }
  function applyVB() {
    const v = st.vb, box = `${v.x} ${v.y} ${v.w} ${v.h}`;
    svg.setAttribute('viewBox', box);
    const fx = $('board-fx'), life = $('board-life');
    if (fx) fx.setAttribute('viewBox', box);
    if (life) life.setAttribute('viewBox', box);
  }
  function zoomAt(f, sx, sy) {
    const v = st.vb, r = svg.getBoundingClientRect();
    const k = Math.max(v.w / r.width, v.h / r.height);
    const ox = (r.width - v.w / k) / 2, oy = (r.height - v.h / k) / 2;
    const px = v.x + (sx - r.left - ox) * k, py = v.y + (sy - r.top - oy) * k;
    const nw = Math.min(st.fit.w * 1.3, Math.max(st.fit.w / 4, v.w / f));
    f = v.w / nw;
    st.vb = { x: px - (px - v.x) / f, y: py - (py - v.y) / f, w: nw, h: v.h / f };
    clampVB(); applyVB();
  }
  function clampVB() {
    const v = st.vb, P = WAVE.layoutOf(st.geo).pan;
    v.x = Math.min(P.x1 - v.w * 0.3, Math.max(P.x0 - v.w * 0.7, v.x));
    v.y = Math.min(P.y1 - v.h * 0.3, Math.max(P.y0 - v.h * 0.7, v.y));
  }
  const ptrs = new Map();
  let gesture = null;
  function clearPtrs() { ptrs.clear(); gesture = null; }
  function pruneStalePtrs(now, e) {
    // A mouse never has multiple pointers, and an orphaned touch older than 8s without movement was dropped by the OS.
    if (e.pointerType === 'mouse') { ptrs.clear(); return; }
    for (const [id, q] of ptrs) if (now - q.t > 8000) ptrs.delete(id);
  }
  svg.addEventListener('pointerdown', (e) => {
    const now = Date.now();
    pruneStalePtrs(now, e);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: now });
    if (ptrs.size === 1) gesture = { moved: 0, target: e.target.closest('[data-k]'), multi: false };
    else if (gesture) gesture.multi = true;
  });
  svg.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p || !st.vb) return;
    const r = svg.getBoundingClientRect(), v = st.vb;
    const k = Math.max(v.w / r.width, v.h / r.height);
    if (ptrs.size === 1) {
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (gesture) gesture.moved += Math.abs(dx) + Math.abs(dy);
      if (gesture && gesture.moved > 8) { v.x -= dx * k; v.y -= dy * k; clampVB(); applyVB(); }
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.entries()].map(([id, q]) => (id === e.pointerId ? { x: e.clientX, y: e.clientY } : q));
      const [a0, b0] = [...ptrs.values()];
      const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y), d1 = Math.hypot(a.x - b.x, a.y - b.y);
      if (d0 > 0) zoomAt(d1 / d0, (a.x + b.x) / 2, (a.y + b.y) / 2);
      const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }, m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k2 = Math.max(st.vb.w / r.width, st.vb.h / r.height);
      st.vb.x -= (m1.x - m0.x) * k2; st.vb.y -= (m1.y - m0.y) * k2; clampVB(); applyVB();
      if (gesture) gesture.multi = true;
    }
    p.x = e.clientX; p.y = e.clientY; p.t = Date.now();
  });
  function endPtr(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (ptrs.size === 0 && gesture) {
      if (!gesture.multi && gesture.moved <= 10 && gesture.target) tapBoard(gesture.target.dataset.k, Number(gesture.target.dataset.id));
      gesture = null;
    }
  }
  function cancelPtr(e) {
    ptrs.delete(e.pointerId);
    if (ptrs.size === 0) gesture = null;
  }
  window.addEventListener('pointerup', endPtr);
  window.addEventListener('pointercancel', cancelPtr);
  window.addEventListener('blur', clearPtrs);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearPtrs(); });
  // Stop the browser's follow-up "click" after a board tap from landing on a sheet or confirm bar we just opened.
  svg.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  svg.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });
  const centerZoom = (f) => { const r = svg.getBoundingClientRect(); zoomAt(f, r.left + r.width / 2, r.top + r.height / 2); };
  $('z-in').onclick = () => centerZoom(1.35);
  $('z-out').onclick = () => centerZoom(1 / 1.35);
  $('z-fit').onclick = () => { fitBoard(); applyVB(); };
  // The ocean is sized to what this screen can reach, so redraw if the board area ever
  // grows past that (rotation, a hint bar closing, a window resize).
  let seaTimer = null;
  const reSea = () => { clearTimeout(seaTimer); seaTimer = setTimeout(() => { if (G() && st.geo) renderSea(); }, 150); };
  window.addEventListener('resize', reSea);
  if (window.ResizeObserver) new ResizeObserver(reSea).observe($('board-wrap'));

  // ---------- board taps ----------
  function tapBoard(kind, id) {
    const g = G();
    if (!myTurn()) return;
    if (st.mode === 'robber' && kind === 'h') {
      if (id === g.robber || id === g.pirate) return toast('Pick a different tile.', true);
      if (((g.legal && g.legal.robberBlocked) || []).includes(id)) return toast('Gentle Bandit: not next to a player with 2 points or fewer.', true);
      if (((g.legal && g.legal.robberFog) || []).includes(id)) return toast('That tile is still hidden in the fog.', true);
      st.sel = { kind: 'h', id };
      const vic = (g.legal.robberVictims || {})[id] || [];
      if (vic.length > 1) { renderBoard(); return openSheet('victim', { hex: id, victims: vic }); }
      const who = g.board.hexes[id].res === 'sea' ? 'pirate' : 'bandit';
      showConfirm(vic.length ? `Move the ${who} here and steal from ${pname(vic[0])}?` : `Move the ${who} here?`, 'Move', () => act({ type: 'moveRobber', hex: id, victim: vic[0] }));
      return renderBoard();
    }
    if (kind === 'v' && ['settlement', 'setupSettlement', 'city'].includes(st.mode)) {
      st.sel = { kind: 'v', id };
      const m = st.mode;
      showConfirm(m === 'city' ? 'Upgrade to a city here?' : 'Build a settlement here?', 'Build',
        () => act(m === 'city' ? { type: 'buildCity', vertex: id } : m === 'setupSettlement' ? { type: 'setupSettlement', vertex: id } : { type: 'buildSettlement', vertex: id }));
      return renderBoard();
    }
    if (kind === 'e' && st.mode === 'moveFrom') { st.moveFrom = id; st.mode = 'moveTo'; st.sel = null; renderGame(); return; }
    if (kind === 'e' && st.mode === 'moveTo') {
      st.sel = { kind: 'e', id };
      const from = st.moveFrom;
      showConfirm('Sail the boat here?', 'Move', () => act({ type: 'moveShip', from, to: id }));
      return renderBoard();
    }
    const L = g.legal || {};
    const boatHere = kind === 'e' && (st.mode === 'ship' || (st.mode === 'setupRoad' && (L.setupShips || []).includes(id) && !(L.roads || []).includes(id)) || (st.mode === 'freeRoad' && (L.ships || []).includes(id) && !(L.roads || []).includes(id)));
    if (boatHere) {
      st.sel = { kind: 'e', id };
      const m = st.mode;
      showConfirm(m === 'freeRoad' ? 'Build a free boat here?' : 'Build a boat here?', 'Build', () => act(m === 'setupRoad' ? { type: 'setupRoad', edge: id, ship: true } : { type: 'buildShip', edge: id }));
      return renderBoard();
    }
    if (kind === 'e' && ['road', 'setupRoad', 'freeRoad'].includes(st.mode)) {
      st.sel = { kind: 'e', id };
      const m = st.mode;
      showConfirm(m === 'freeRoad' ? 'Build a free road here?' : 'Build a road here?', 'Build', () => act(m === 'setupRoad' ? { type: 'setupRoad', edge: id } : { type: 'buildRoad', edge: id }));
      return renderBoard();
    }
  }
  function showConfirm(text, yes, fn) {
    $('confirm-text').textContent = text; $('confirm-yes').textContent = yes;
    $('confirm').classList.remove('hidden');
    const shownAt = Date.now();
    $('confirm-yes').onclick = () => {
      if (Date.now() - shownAt < 350) return; // ignore a ghost click from the tap that opened it
      hideConfirm(); st.sel = null;
      if (['settlement', 'city', 'ship', 'moveTo'].includes(st.mode)) st.mode = null; // one build per pick; tap Build again for more
      // Roads: stay in road mode so you can keep chaining roads (along the coast too) without reopening Build.
      fn();
    };
  }
  function hideConfirm() { $('confirm').classList.add('hidden'); }
  $('confirm-no').onclick = () => { hideConfirm(); st.sel = null; if (st.mode === 'road' || st.mode === 'settlement' || st.mode === 'city') { /* stay in build mode */ } renderBoard(); };

  // ---------- game render ----------
  function renderGame(prev) {
    const g = G();
    // auto modes
    if (myTurn()) {
      if (g.step === 'setupSettlement') st.mode = 'setupSettlement';
      else if (g.step === 'setupRoad') st.mode = 'setupRoad';
      else if (g.step === 'robber') st.mode = 'robber';
      else if (g.step === 'roadBuilding') st.mode = 'freeRoad';
      else if (!['road', 'settlement', 'city', 'ship', 'moveFrom', 'moveTo'].includes(st.mode)) st.mode = null;
      // No road left to place (out of wood + brick, or no open edge): leave road mode.
      if (st.mode === 'road' && g.step === 'main' && !((g.legal && g.legal.roads) || []).length) st.mode = null;
    } else st.mode = null;
    if (!st.sel) hideConfirm();
    // flash rolled tiles
    if (g.dice && (!prev || prev.turnNo !== g.turnNo || !prev.dice)) { st.flash = true; setTimeout(() => { st.flash = false; if (G()) renderBoard(); }, 2800); }
    renderPlayers(); renderStatus(); renderBoard(); renderHand(); renderActions(); renderTradeBanner(); renderDice(); renderHint(); renderSideLog(); paintCosts(); renderDeckBadge(); renderPauseBanner();
    // new log lines -> toast the latest one
    const last = g.log[g.log.length - 1];
    if (last && last.t !== st.lastLog) { if (st.lastLog !== -1 && !st.announced) toast(stealText(g) || last.text); st.lastLog = last.t; }
    // forced sheets
    const need = g.discardNeed && me() && g.discardNeed[me().seat];
    if (need && st.sheet !== 'discard') openSheet('discard', { need });
    else if (!need && st.sheet === 'discard') closeSheet();
    if (g.phase === 'over' && st.sheet !== 'over') openSheet('over');
    if (st.sheet && st.sheet !== 'over' && st.sheet !== 'discard' && st.sheet !== 'rules' && st.sheet !== 'log' && st.sheet !== 'settings' && st.sheet !== 'menu') refreshSheet();
  }
  // Host paused the game for everyone: a banner on every screen; only the host gets the Resume button.
  function renderPauseBanner() {
    const el = $('pause-banner'), p = st.room && st.room.paused, host = st.room && st.room.hostId === pid;
    if (!el) return;
    const g = G();
    if (!p || !g || g.phase === 'over') { el.classList.add('hidden'); el._html = ''; return; }
    const html = `<span class="pb-ico">⏸</span><span class="pb-txt"><b>Game paused</b><small>${esc(p.by)} paused it for everyone. ${host ? 'Tap Resume when you’re ready.' : 'The host will resume soon.'}</small></span>` + (host ? '<button id="pb-resume" class="primary">▶ Resume</button>' : '');
    if (el._html !== html) { el.innerHTML = html; el._html = html; const b = $('pb-resume'); if (b) b.onclick = () => socket.emit('pauseGame', { on: false }); }
    el.classList.remove('hidden');
  }
  function stealText(g) {
    const s = g.lastSteal, last = g.log[g.log.length - 1];
    if (!s || !last || s.t !== last.t || !me() || !s.res) return null;
    return s.to === me().seat ? `You stole {{${s.res}}} ${A.RES_NAME[s.res]} from ${G().players[s.from].name}.` : `${G().players[s.to].name} stole your {{${s.res}}} ${A.RES_NAME[s.res]}.`;
  }
  // Harbor Boss house rule: the player with the most harbor points shows an ⚓ badge, styled like the
  // Longest Road / Largest Army badges. The badge itself has no count (neither do those), so the
  // harbor point count goes in its tooltip and in the player's sheet.
  function harborBossOn(g) { return !!(g && g.rules && g.rules.harborBoss); }
  function harborBossBadge(g, i) {
    if (!harborBossOn(g) || !g.harborBoss || g.harborBoss.owner !== i) return '';
    const n = g.harborBoss.pts || (g.harborPts && g.harborPts[i]) || 0;
    return `<i class="hb-badge" title="Harbor Boss (${n} harbor point${n === 1 ? '' : 's'})">⚓</i>`;
  }
  function renderPlayers() {
    const g = G();
    $('players').classList.toggle('many', g.players.length >= 5);
    if (!setHTML($('players'), g.players.map((p, i) => {
      const seat = st.room.seats[i] || {};
      const cur = i === g.current && g.phase !== 'over';
      const away = !seat.bot && !seat.connected;
      return `<button class="pchip${cur ? ' cur' : ''}${away ? ' away' : ''}" data-seat="${i}" style="${pcStyle(p.color, 0.22)}">` +
        `<span class="prow">${avatarHTML(p.avatar, p.color, 'xs')}<span class="pname">${esc(p.bot ? p.name.replace(/^Bot /, '') : p.name)}${away ? ' 📵' : ''}${seat.auto && !p.bot ? ' 🤖' : ''}</span></span>` +
        `<span class="pstats"><b>⭐${p.vp}</b> 🎴${p.cards} 🃏${p.devCount}${p.knights ? ' 🤠' + p.knights : ''}${g.fish ? ' 🐟' + g.fish[i] : ''}${g.coins ? ' 🪙' + g.coins[i] : ''}${g.richest === i ? ' 👑' : ''}${g.boot === i ? ' 👢' : ''}</span>` +
        `<span class="badges">${g.longestRoad.owner === i ? '<i title="Longest Road">🛣️</i>' : ''}${g.largestArmy.owner === i ? '<i title="Largest Army">🛡️</i>' : ''}${harborBossBadge(g, i)}</span>${gainBadge(i)}</button>`;
    }).join(''))) return;
    $('players').querySelectorAll('.pchip').forEach(b => { b.onclick = () => openSheet('player', { seat: Number(b.dataset.seat) }); });
  }
  function renderStatus() {
    const g = G(), el = $('status');
    let t;
    if (g.phase === 'over') t = g.endedEarly ? '🏁 The host ended the game.' : `🏆 ${pname(g.winner)} wins!`;
    else if (myTurn()) {
      t = ({
        setupSettlement: 'Your turn: tap a glowing corner to place a settlement.',
        setupRoad: 'Now place a road next to it.',
        roll: 'Your turn: roll the dice.',
        robber: 'Move the bandit: tap a tile.',
        discard: 'Waiting for discards…',
        roadBuilding: `Place ${g.freeRoads} free road${g.freeRoads > 1 ? 's' : ''}: tap a glowing edge next to your road or house.`,
        main: st.mode === 'ship' ? 'Tap a glowing sea edge to build a boat.' : st.mode === 'moveFrom' ? 'Tap the boat you want to move.' : st.mode === 'moveTo' ? 'Tap where the boat should go.' : st.mode === 'road' ? 'Tap a glowing edge next to your road or house. The coast counts too.' : st.mode === 'settlement' ? 'Tap a glowing corner to build a settlement.' : st.mode === 'city' ? 'Tap one of your settlements to make it a city.' : g.pair ? 'Partner turn: build, buy, or bank trade.' : 'Build, trade, or end your turn.',
      })[g.step];
    } else {
      const who = pname(g.current);
      t = g.step === 'discard' ? 'Seven! Waiting for discards…' : g.phase === 'setup' ? `${who} is placing…` : g.pair ? `${who}'s partner turn.` : `${who}'s turn.`;
    }
    el.innerHTML = `<span class="dot" style="background:${g.players[g.current].color}"></span>${t}`;
    el.classList.toggle('mine', !!myTurn());
    renderTurnClock();
  }
  setInterval(renderTurnClock, 250);
  // The "what do I do now?" line for beginners. It reads the server's view only.
  function hintText() {
    const g = G(), m = me();
    if (!g || !m || g.phase === 'over') return null;
    const who = (seat) => g.players[seat].name;
    const t = g.trade;
    if (g.step === 'discard' && g.discardNeed && g.discardNeed[m.seat]) return `Seven! You hold more than 7 cards, so pick ${g.discardNeed[m.seat]} to give back.`;
    if (t && t.from !== m.seat && g.step === 'main' && t.responses[m.seat] === undefined) {
      if (t.open) return st.tradeModal === 'dismissed'
        ? `${who(t.from)} is looking for cards. Tap Request waiting to counter or decline.`
        : `${who(t.from)} is looking for cards. Send a counter-offer or decline below.`;
      return st.tradeModal === 'dismissed'
        ? `${who(t.from)} offered you a trade. Tap Offer waiting to accept, counter, or decline.`
        : `${who(t.from)} offered you a trade. Accept, counter, or decline below.`;
    }
    if (t && t.from !== m.seat && g.step === 'main' && t.responses[m.seat] === 'counter') return `Your counter-offer is in. Waiting for ${who(t.from)} to answer.`;
    if (t && t.from === m.seat && g.step === 'main') return Object.keys(t.counters || {}).length
      ? 'Counter-offers are in. Accept one, decline it, or cancel the trade.'
      : 'Waiting for answers. Trade with someone who accepted, accept a counter-offer, or cancel.';
    if (!myTurn()) {
      if (g.step === 'discard') return 'Seven! Waiting for players with more than 7 cards to discard.';
      if (g.phase === 'setup') return `${who(g.current)} is placing a starting settlement and road. Your turn comes soon.`;
      if (g.pair) return `${who(g.current)} has a partner turn after ${who(g.pair.of)}: building and bank trades only.`;
      if (g.paired && g.players.length >= 5) {
        const partnerOf = (g.current + 3) % g.players.length;
        if (partnerOf === m.seat) return `${who(g.current)} is playing. You get a partner turn right after: build or trade with the bank.`;
      }
      return `${who(g.current)} is playing. You collect cards when a number touches your buildings. Offered trades show up here.`;
    }
    const L = g.legal || {};
    switch (g.step) {
      case 'setupSettlement': return 'Place a settlement: tap a glowing corner. Next to a 6 or 8 with 3 different resources is great.';
      case 'setupRoad': return 'Now place a road touching your new settlement.';
      case 'roll': return L.playable && L.playable.includes('knight') ? 'Roll the dice (or play your Knight first).' : 'Roll the dice.';
      case 'robber': return 'Seven! Tap a tile to move the bandit there. It stops making cards and you steal one.';
      case 'roadBuilding': return `Place ${g.freeRoads} free road${g.freeRoads > 1 ? 's' : ''}.`;
      case 'main': {
        if (st.mode === 'road') return 'Tap a glowing edge next to your road or house. Roads can go along the coast too.';
        if (st.mode) return 'Tap a glowing spot, then confirm.';
        if (g.pair) return `Partner turn (after ${who(g.pair.of)}): build, buy a card, play one card, or trade with the bank. No roll and no player trades. Then End turn.`;
        if ((L.cities || []).length) return 'You can build a city (worth 2 points). Tap Build.';
        if ((L.settlements || []).length) return 'You can build a settlement. Tap Build.';
        if (L.canBuyDev) return g.devLeft <= 3 ? `Only ${g.devLeft} development card${g.devLeft === 1 ? '' : 's'} left in the deck. Build, trade, or buy a card.` : 'Build, trade, or buy a card. Then End turn.';
        if (g.devLeft === 0) return 'The development card deck is empty. Build or trade, then End turn.';
        if (g.devLeft > 0 && g.devLeft <= 3) return `Only ${g.devLeft} development card${g.devLeft === 1 ? '' : 's'} left in the deck. Build or trade, then End turn.`;
        return 'Build or trade, then End turn.';
      }
    }
    return null;
  }
  function renderHint() {
    const el = $('hint'), txt = store.get('tips') === '0' ? null : hintText();
    if (!txt) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    if (setHTML(el, `<span>💡 ${esc(txt)}</span><button id="hint-x" aria-label="Hide tips">✕</button>`)) {
      $('hint-x').onclick = () => { store.set('tips', '0'); renderHint(); toast('Tips hidden. Turn them back on in the sound ⚙ menu.'); };
    }
  }

  // ---------- how to play ----------
  let hwBuilt = false, hwIdx = 0;
  function hwPaint() {
    const sc = $('hw-scroll'), w = sc.clientWidth || 1;
    hwIdx = Math.max(0, Math.min(window.HOWTO.count - 1, Math.round(sc.scrollLeft / w)));
    $('hw-count').textContent = `${hwIdx + 1} / ${window.HOWTO.count}`;
    $('hw-name').textContent = window.HOWTO.titles[hwIdx];
    $('hw-dots').querySelectorAll('i').forEach((d, i) => { d.className = i < hwIdx ? 'done' : i === hwIdx ? 'cur' : ''; });
    $('hw-back').disabled = hwIdx === 0;
    $('hw-next').textContent = hwIdx === window.HOWTO.count - 1 ? 'Got it ✓' : 'Next →';
  }
  function hwGo(i) { const sc = $('hw-scroll'); sc.scrollTo({ left: i * sc.clientWidth, behavior: 'smooth' }); }
  function openHowto(card) {
    if (typeof card !== 'number') card = null;
    if (!hwBuilt) {
      hwBuilt = true;
      $('hw-scroll').innerHTML = window.HOWTO.render();
      $('hw-dots').innerHTML = Array.from({ length: window.HOWTO.count }, () => '<i></i>').join('');
      let raf = 0;
      $('hw-scroll').addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(hwPaint); }, { passive: true });
      $('hw-back').onclick = () => hwGo(Math.max(0, hwIdx - 1));
      $('hw-next').onclick = () => { if (hwIdx >= window.HOWTO.count - 1) closeHowto(); else hwGo(hwIdx + 1); };
      $('hw-close').onclick = closeHowto;
    }
    closeSheet();
    $('howto').classList.remove('hidden');
    const sc0 = $('hw-scroll'); sc0.scrollLeft = card ? card * sc0.clientWidth : 0; hwPaint();
    store.set('seenHowto', '1');
  }
  function closeHowto() { $('howto').classList.add('hidden'); }
  window.__openHowto = openHowto;

  function renderDice() {
    const g = G(), d = $('dice');
    if (!g.dice) { d.innerHTML = ''; return; }
    const faces = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
    d.innerHTML = `<span>${faces[g.dice[0]]}</span><span>${faces[g.dice[1]]}</span><b>${g.dice[0] + g.dice[1]}</b>`;
    if (st.lastDice !== g.turnNo + ':' + g.dice.join()) { st.lastDice = g.turnNo + ':' + g.dice.join(); d.classList.remove('pop'); void d.offsetWidth; d.classList.add('pop'); }
  }
  function renderHand() {
    const m = me();
    if (!m) { setHTML($('hand'), '<div class="spectate">Watching</div>'); return; }
    if (!setHTML($('hand'), RES.map(r => `<div class="card r-${r}${m.hand[r] ? '' : ' zero'}">${A.mark(r, 28)}<b>${m.hand[r]}</b><small>${A.RES_NAME[r]}</small>${handPlus(r)}</div>`).join('') +
      `<button class="card dev" id="hand-dev"><span class="em">🃏</span><b>${m.dev.length}</b><small>Cards</small></button>`)) return;
    $('hand-dev').onclick = () => openSheet('dev');
  }
  function renderActions() {
    const g = G(), nav = $('actions');
    const btn = (id, label, cls = '', dis = false) => `<button id="${id}" class="${cls}"${dis ? ' disabled' : ''}>${label}</button>`;
    let h = '';
    if (g.phase === 'over') h = btn('a-over', '🏆 Results', 'primary');
    else if (!myTurn()) h = btn('a-dev', '🃏 My cards') + btn('a-log', '📜 Log') + btn('a-rules', '❓ Rules');
    else if (g.step === 'roll') h = btn('a-roll', '🎲 Roll', 'primary big') + btn('a-dev', '🃏 Cards' + (g.legal.playable.length ? ' •' : ''));
    else if (g.step === 'main') {
      h = st.mode ? btn('a-cancel', '✕ Stop building', 'wide') :
        btn('a-build', '🔨 Build') + btn('a-trade', '🤝 Trade') + btn('a-dev', '🃏 Cards' + (g.legal.playable.length ? ' •' : '')) + btn('a-end', '✅ End turn', 'primary');
    } else if (g.step === 'roadBuilding') h = btn('a-endrb', 'Done placing roads');
    else h = btn('a-log', '📜 Log') + btn('a-rules', '❓ Rules');
    if (!setHTML(nav, h)) return;
    const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
    on('a-roll', () => act({ type: 'roll' }));
    on('a-build', () => openSheet('build'));
    on('a-trade', () => openSheet('trade', { tab: 'bank' }));
    on('a-dev', () => openSheet('dev'));
    on('a-end', () => {
      const b = $('a-end');
      if (store.get('confirmEnd') === '1' && b && !b.dataset.armed) { b.dataset.armed = '1'; b.textContent = '👆 Tap again to end turn'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = '✅ End turn'; } }, 3000); return; }
      if (G().trade) act({ type: 'cancelTrade' }); act({ type: 'endTurn' });
    });
    on('a-cancel', () => { st.mode = null; st.sel = null; hideConfirm(); renderGame(); });
    on('a-endrb', () => act({ type: 'endRoadBuilding' }));
    on('a-log', () => openSheet('log'));
    on('a-rules', () => openHowto());
    on('a-over', () => openSheet('over'));
  }
  $('btn-log').onclick = () => openSheet('log');
  $('btn-costs').onclick = () => openSheet('costs');

  function bundlePills(b, hand) {
    return RES.filter(r => b[r]).map(r => {
      const short = hand && hand[r] < b[r];
      const have = hand ? ` · you have ${hand[r]}` : '';
      return `<span class="tm-pill${short ? ' short' : ''}">${A.mark(r, 32)}<span class="tm-pill-n">${b[r]}</span><small>${A.RES_NAME[r]}${have}</small></span>`;
    }).join('');
  }
  function isTradeModalOpen() {
    const el = $('trade-modal');
    return !!(el && !el.classList.contains('hidden'));
  }
  function dismissTradeModal() {
    if (!isTradeModalOpen()) return;
    st.tradeModal = 'dismissed';
    renderTradeModal();
  }
  function showTradeModal() {
    st.tradeModal = 'open';
    st.tradeModalAt = Date.now();
    renderTradeModal();
  }
  function hideTradeUI() {
    ['trade-modal', 'trade-modal-bg', 'trade-chip'].forEach(id => { const e = $(id); if (e) e.classList.add('hidden'); });
    const modal = $('trade-modal');
    if (modal) { modal.classList.remove('pop', 'remind'); delete modal.dataset.tid; delete modal.dataset.kind; }
    if (st.tradeRemindTimer) { clearTimeout(st.tradeRemindTimer); st.tradeRemindTimer = null; }
  }
  function armTradeRemind() {
    if (st.tradeRemindTimer) clearTimeout(st.tradeRemindTimer);
    st.tradeRemindTimer = setTimeout(() => {
      const modal = $('trade-modal');
      if (!isTradeModalOpen() || st.tradeModal !== 'open') return;
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      modal.classList.add('remind');
    }, 8000);
  }
  function renderTradeBanner() {
    const el = $('trade-banner');
    if (el) el.classList.add('hidden');
    renderTradeModal();
  }
  function renderTradeModal() {
    const g = G(), t = g && g.trade, m = me();
    const bg = $('trade-modal-bg'), modal = $('trade-modal'), chip = $('trade-chip'), card = $('tm-card');
    if (!bg || !modal || !chip || !card) return;
    if (!t || !m || g.step !== 'main') {
      hideTradeUI();
      st.tradeModal = null;
      st.tradeModalId = null;
      st.counterDraft = null;
      return;
    }
    const offerer = t.from === m.seat;
    const resp = t.responses[m.seat];
    const counters = t.counters || {};
    const myCounter = counters[m.seat];
    // Already declined or auto-declined: not involved anymore, only the log / toast remains.
    if (!offerer && (resp === 'decline' || resp === 'cantAfford' || resp === 'counterDeclined')) { hideTradeUI(); st.counterDraft = null; return; }
    if (st.counterDraft && st.counterDraft.tid !== t.id) st.counterDraft = null;

    if (st.tradeModalId !== t.id) {
      st.tradeModalId = t.id;
      st.tradeModal = 'open';
      st.tradeModalAt = Date.now();
      st.counterDraft = null;
    }
    if (!st.tradeModal) st.tradeModal = 'open';

    const who = g.players[t.from] ? g.players[t.from].name : 'Someone';
    const nCounters = Object.keys(counters).length;
    if (st.tradeModal === 'dismissed') {
      modal.classList.add('hidden');
      bg.classList.add('hidden');
      modal.classList.remove('pop', 'remind');
      chip.classList.remove('hidden');
      chip.textContent = offerer ? (nCounters ? `Counter-offer${nCounters > 1 ? 's' : ''} waiting` : 'Waiting for answers')
        : resp === 'accept' ? 'You accepted — waiting' : resp === 'counter' ? 'Counter sent — waiting'
        : t.open ? 'Request waiting' : 'Offer waiting';
      chip.onclick = () => showTradeModal();
      return;
    }

    chip.classList.add('hidden');
    bg.classList.remove('hidden');
    modal.classList.remove('hidden');
    bg.onclick = () => dismissTradeModal();

    const cnt = (b) => RES.reduce((a, r) => a + ((b && b[r]) || 0), 0);
    let html, kind;
    if (offerer) {
      kind = 'wait' + (nCounters ? '-c' + nCounters : '');
      const rows = g.players.filter(p => p.seat !== t.from).map(p => {
        const r = t.responses[p.seat];
        const c = counters[p.seat];
        const name = `<span class="tm-name">${esc(p.name)}${p.bot ? ' 🤖' : ''}</span>`;
        if (c) {
          const can = RES.every(x => (m.hand[x] || 0) >= (c.want[x] || 0));
          return `<li class="tm-counter" style="--pc:${p.color}">${name}` +
            `<div class="tm-crow"><div class="tm-cside"><span class="tm-clab">Gives you</span><div class="tm-pills">${bundlePills(c.give)}</div></div>` +
            `<span class="tm-cfor" aria-hidden="true">⇄</span>` +
            `<div class="tm-cside"><span class="tm-clab">Wants</span><div class="tm-pills">${bundlePills(c.want, m.hand)}</div></div></div>` +
            (can ? '' : `<p class="tm-can no">You don’t have the cards ${esc(p.name)} wants.</p>`) +
            `<div class="tm-cbtns"><button type="button" class="primary" data-cacc="${p.seat}"${can ? '' : ' disabled'}>Accept</button><button type="button" data-cdec="${p.seat}">Decline</button></div></li>`;
        }
        const status = r === 'accept'
          ? `<button class="primary" data-with="${p.seat}">Trade with ${esc(p.name)}</button>`
          : r === 'cantAfford' ? '<span class="no cant">Declined (can’t afford)</span>'
          : r === 'counterDeclined' ? '<span class="no">Counter declined</span>'
          : r === 'decline' ? '<span class="no">Declined</span>' : '<span class="wait">Waiting…</span>';
        return `<li style="--pc:${p.color}">${name}${status}</li>`;
      }).join('');
      html = `<h2 id="tm-title">${nCounters ? 'Counter-offers are in' : 'Waiting for answers'}</h2>` +
        (t.open
          ? `<div class="tm-row"><div class="tm-lab">You asked for</div><div class="tm-pills">${bundlePills(t.want)}</div></div><p class="tm-note">Open request: others can counter-offer what they’d like in return.</p>`
          : `<div class="tm-row"><div class="tm-lab">You offer</div><div class="tm-pills">${bundlePills(t.give)}</div></div>` +
            `<div class="tm-row"><div class="tm-lab">You want</div><div class="tm-pills">${bundlePills(t.want)}</div></div>`) +
        `<ul class="tm-people">${rows}</ul>` +
        `<button type="button" class="tm-cancel" id="tb-cancel">Cancel ${t.open ? 'request' : 'offer'}</button>` +
        `<button type="button" class="tm-later" id="tm-later">Look at the board</button>` +
        `<p class="tm-keys">Esc hides this · it does not cancel the offer</p>`;
    } else if (st.counterDraft) {
      kind = 'counterdraft';
      const d = st.counterDraft;
      const color = g.players[t.from] ? g.players[t.from].color : '#888';
      const overlap = RES.some(r => d.give[r] && d.want[r]);
      const ok = cnt(d.give) > 0 && cnt(d.want) > 0 && !overlap && RES.every(r => d.give[r] <= (m.hand[r] || 0));
      const why = !cnt(d.give) ? 'Pick at least one card to give.' : !cnt(d.want) ? `Pick what you want from ${who}.` : overlap ? 'Don’t trade a resource for itself.' : '';
      html = `<h2 id="tm-title"><span class="tm-who" style="--pc:${color}"></span>Counter-offer to ${esc(who)}</h2>` +
        `<p class="note">You give</p>` + tmStepper('give', d.give, m.hand) +
        `<p class="note">You want from ${esc(who)}</p>` + tmStepper('want', d.want) +
        (why ? `<p class="tm-can ${cnt(d.give) && cnt(d.want) ? 'no' : 'hint'}">${esc(why)}</p>` : '') +
        `<div class="tm-actions"><button type="button" class="big primary" id="tc-send"${ok ? '' : ' disabled'}>${myCounter ? 'Update counter' : 'Send counter'}</button><button type="button" class="big" id="tc-back">Back</button></div>`;
    } else if (resp === 'counter' && myCounter) {
      kind = 'countered';
      html = `<h2 id="tm-title">Counter-offer sent</h2>` +
        `<p style="text-align:center;font-weight:700">Waiting for ${esc(who)} to answer your counter-offer.</p>` +
        `<div class="tm-row"><div class="tm-lab">You give</div><div class="tm-pills">${bundlePills(myCounter.give, m.hand)}</div></div>` +
        `<div class="tm-row"><div class="tm-lab">You want</div><div class="tm-pills">${bundlePills(myCounter.want)}</div></div>` +
        `<div class="tm-actions"><button type="button" class="big" id="tc-edit">Change counter</button><button type="button" class="big" id="tb-no">Decline</button></div>` +
        `<button type="button" class="tm-later" id="tm-later">Look at the board</button>`;
    } else if (resp === 'accept') {
      kind = 'accepted';
      html = `<h2 id="tm-title">You accepted</h2>` +
        `<p style="text-align:center;font-weight:700">Waiting for ${esc(who)} to confirm the trade.</p>` +
        `<div class="tm-row"><div class="tm-lab">They give you</div><div class="tm-pills">${bundlePills(t.give)}</div></div>` +
        `<div class="tm-row"><div class="tm-lab">They want</div><div class="tm-pills">${bundlePills(t.want, m.hand)}</div></div>` +
        `<button type="button" class="big" id="tb-undo">Take it back</button>` +
        `<button type="button" class="tm-later" id="tm-later">Look at the board</button>`;
    } else if (t.open) {
      kind = 'open';
      const color = g.players[t.from] ? g.players[t.from].color : '#888';
      const can = RES.every(x => (m.hand[x] || 0) >= (t.want[x] || 0));
      html = `<h2 id="tm-title"><span class="tm-who" style="--pc:${color}"></span>${esc(who)} is looking for…</h2>` +
        `<div class="tm-row"><div class="tm-lab">${esc(who)} wants</div><div class="tm-pills">${bundlePills(t.want, m.hand)}</div></div>` +
        `<p class="tm-note">Open request: ${esc(who)} didn’t say what they’ll give. Send a counter-offer with what you’d like in return.</p>` +
        `<p class="tm-can ${can ? 'ok' : 'no'}">${can ? 'You have the cards.' : 'You don’t have the cards they want.'}</p>` +
        `<div class="tm-actions"><button type="button" class="big primary" id="tc-open"${can ? '' : ' disabled'}>Counter</button><button type="button" class="big" id="tb-no">Decline</button></div>` +
        `<button type="button" class="tm-later" id="tm-later">Not now</button>` +
        `<p class="tm-keys">Esc hides this until you decide (it does not decline)</p>`;
    } else {
      kind = 'offer';
      const can = RES.every(x => m.hand[x] >= t.want[x]);
      const color = g.players[t.from] ? g.players[t.from].color : '#888';
      html = `<h2 id="tm-title"><span class="tm-who" style="--pc:${color}"></span>${esc(who)} offered a trade</h2>` +
        `<div class="tm-row"><div class="tm-lab">They give you</div><div class="tm-pills">${bundlePills(t.give)}</div></div>` +
        `<div class="tm-row"><div class="tm-lab">They want</div><div class="tm-pills">${bundlePills(t.want, m.hand)}</div></div>` +
        `<p class="tm-can ${can ? 'ok' : 'no'}">${can ? 'You have the cards.' : 'You don’t have the cards they want.'}</p>` +
        `<div class="tm-actions"><button type="button" class="big primary" id="tb-yes"${can ? '' : ' disabled'}>Accept</button><button type="button" class="big" id="tb-no">Decline</button></div>` +
        `<button type="button" class="tm-counter-btn" id="tc-open">🤝 Counter-offer</button>` +
        `<button type="button" class="tm-later" id="tm-later">Not now</button>` +
        `<p class="tm-keys">Enter accepts · Esc hides this until you decide (it does not decline)</p>`;
    }

    const fresh = modal.dataset.tid !== String(t.id) || modal.dataset.kind !== kind;
    if (setHTML(card, html) || fresh) {
      const y = $('tb-yes'), n = $('tb-no'), c = $('tb-cancel'), u = $('tb-undo'), later = $('tm-later');
      if (y) y.onclick = () => act({ type: 'respondTrade', id: t.id, accept: true });
      if (n) n.onclick = () => act({ type: 'respondTrade', id: t.id, accept: false });
      if (u) u.onclick = () => act({ type: 'respondTrade', id: t.id, accept: false });
      if (c) c.onclick = () => act({ type: 'cancelTrade' });
      if (later) later.onclick = () => dismissTradeModal();
      card.querySelectorAll('[data-with]').forEach(b => { b.onclick = () => act({ type: 'confirmTrade', with: Number(b.dataset.with) }); });
      card.querySelectorAll('[data-cacc]').forEach(b => { b.onclick = () => act({ type: 'acceptCounter', with: Number(b.dataset.cacc) }); });
      card.querySelectorAll('[data-cdec]').forEach(b => { b.onclick = () => act({ type: 'declineCounter', with: Number(b.dataset.cdec) }); });
      const openC = () => {
        const give = zero();
        if (myCounter) Object.assign(give, myCounter.give);
        else for (const r of RES) give[r] = Math.min(t.want[r] || 0, m.hand[r] || 0);
        const want = zero();
        if (myCounter) Object.assign(want, myCounter.want);
        else if (!t.open) for (const r of RES) want[r] = t.give[r] || 0;
        st.counterDraft = { tid: t.id, give, want };
        renderTradeModal();
      };
      const co = $('tc-open'), ce = $('tc-edit'), cb = $('tc-back'), cs = $('tc-send');
      if (co) co.onclick = openC;
      if (ce) ce.onclick = openC;
      if (cb) cb.onclick = () => { st.counterDraft = null; renderTradeModal(); };
      if (cs) cs.onclick = () => { const d = st.counterDraft; st.counterDraft = null; act({ type: 'counterTrade', id: t.id, give: d.give, want: d.want }); renderTradeModal(); };
      card.querySelectorAll('[data-cs]').forEach(b => {
        b.onclick = () => {
          const d = st.counterDraft; if (!d) return;
          const bag = d[b.dataset.cs], r = b.dataset.r;
          bag[r] = Math.max(0, Math.min(19, bag[r] + Number(b.dataset.d)));
          renderTradeModal();
        };
      });
    }
    if (fresh) {
      modal.dataset.tid = String(t.id);
      modal.dataset.kind = kind;
      modal.classList.remove('pop', 'remind');
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduce) { void modal.offsetWidth; modal.classList.add('pop'); }
      armTradeRemind();
    }
  }
  function tmStepper(name, b, max) {
    return `<div class="steppers tm-step">${RES.map(r => `<div class="stp">${A.mark(r, 26)}` +
      `<button type="button" data-cs="${name}" data-r="${r}" data-d="-1" aria-label="less ${r}"${b[r] <= 0 ? ' disabled' : ''}>−</button><b>${b[r]}</b><button type="button" data-cs="${name}" data-r="${r}" data-d="1" aria-label="more ${r}"${max && b[r] >= max[r] ? ' disabled' : ''}>+</button></div>`).join('')}</div>`;
  }

  // ---------- bot speed (the host picks it for the room; the server paces the bots) ----------
  function speedRow() {
    if (!st.room) return '';
    const cur = st.room.speed || 'normal', host = st.room.hostId === pid;
    const b = (v, label) => `<button class="seg-b${cur === v ? ' on' : ''}" data-speed="${v}"${host ? '' : ' disabled'} aria-pressed="${cur === v}">${label}</button>`;
    return `<div class="snd-row" style="display:block"><div>Game speed<small>${host ? 'How fast the bots play' : 'The host picks how fast the bots play'}</small></div><div class="seg">${b('slow', 'Slow')}${b('normal', 'Normal')}${b('fast', 'Fast')}</div></div>`;
  }

  // ---------- sheets ----------
  function openSheet(kind, data) {
    st.sheet = kind; st.draft = Object.assign({}, data || {});
    if (kind === 'trade') Object.assign(st.draft, { give: zero(), want: zero(), bgive: null, bget: null });
    if (kind === 'discard') st.draft.cards = zero();
    if (kind === 'dev') st.draft.pick = [];
    $('sheet').classList.remove('hidden'); $('sheet-bg').classList.remove('hidden');
    $('sheet')._html = null; st.sheetAt = Date.now();
    refreshSheet();
  }
  function closeSheet() { st.sheet = null; $('sheet').classList.add('hidden'); $('sheet-bg').classList.add('hidden'); }
  $('sheet-bg').onclick = () => { if (st.sheet !== 'discard' && Date.now() - (st.sheetAt || 0) > 450) closeSheet(); };
  const zero = () => ({ wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 });
  const costText = (c) => Object.entries(c).flatMap(([r, n]) => Array.from({ length: n }, () => A.mark(r, 20))).join('');
  function stepper(name, b, max) {
    return `<div class="steppers">${RES.map(r => `<div class="stp">${A.mark(r, 26)}` +
      `<button data-s="${name}" data-r="${r}" data-d="-1" aria-label="less ${r}">−</button><b>${b[r]}</b><button data-s="${name}" data-r="${r}" data-d="1" aria-label="more ${r}"${max && b[r] >= max[r] ? ' disabled' : ''}>+</button></div>`).join('')}</div>`;
  }
  // Forced discard: each resource shows how many you hold, how many are left after your picks, and +/- to pick.
  function discardPicker(b, hand) {
    const hd = hand || zero();
    return `<div class="steppers dc-pick">${RES.map(r => {
      const have = hd[r] || 0, left = Math.max(0, have - b[r]);
      return `<div class="stp${have ? '' : ' none'}${b[r] ? ' picked' : ''}" data-res="${r}">${A.mark(r, 26)}` +
        `<span class="dc-have" aria-label="you have ${have} ${r}">Have <b>${have}</b></span>` +
        `<button data-s="cards" data-r="${r}" data-d="-1" aria-label="discard one fewer ${r}"${b[r] <= 0 ? ' disabled' : ''}>−</button>` +
        `<b class="dc-n" aria-label="${b[r]} ${r} to discard">${b[r]}</b>` +
        `<button data-s="cards" data-r="${r}" data-d="1" aria-label="discard one more ${r}"${b[r] >= have ? ' disabled' : ''}>+</button>` +
        `<span class="dc-left">${b[r] ? `${left} left` : '&nbsp;'}</span></div>`;
    }).join('')}</div>`;
  }
  function wireSteppers(el) {
    el.querySelectorAll('[data-s]').forEach(b => {
      b.onclick = () => {
        const bag = st.draft[b.dataset.s], r = b.dataset.r;
        bag[r] = Math.max(0, Math.min(19, bag[r] + Number(b.dataset.d)));
        refreshSheet();
      };
    });
  }
  const sw = (id, on, label, sub) => `<div class="snd-row"><div>${label}<small>${sub}</small></div><button class="switch${on ? ' on' : ''}" id="${id}" role="switch" aria-checked="${on}" aria-label="${label.replace(/<[^>]*>/g, '')}"></button></div>`;
  const slider = (id, label, v) => `<div class="snd-row" style="display:block"><div>${label}</div><input type="range" id="${id}" min="0" max="100" value="${Math.round(v * 100)}" aria-label="${label}"></div>`;
  function audioRows() {
    return (audio.supported ? '' : '<p class="note">This browser can’t play game sounds. Everything else works.</p>') +
      sw('sw-mute', audio.settings.mute, 'Mute everything', 'Silences all sound until you turn it off') +
      slider('master', 'Master volume', audio.settings.masterVol) +
      sw('sw-sfx', audio.settings.sfx, 'Sound effects', 'Dice, building, trades') +
      slider('vol', 'Sound effects volume', audio.settings.vol) +
      sw('sw-bgm', audio.settings.bgm, 'Music', 'Medieval folk in the background') +
      slider('bgm-vol', 'Music volume', audio.settings.bgmVol) +
      sw('sw-music', audio.settings.music, 'Island waves', 'Soft ocean in the background') +
      '<button class="big" id="snd-test">▶ Test the dice</button>';
  }
  function refreshSheet() {
    const el = $('sheet'), g = G(), d = st.draft, m = me();
    let h = '';
    const close = '<button class="sheet-x" id="sx" aria-label="Close">✕</button>';
    switch (st.sheet) {
      case 'rules':
        h = `${close}<h3>How to play</h3><ol class="rules">
<li><b>Goal:</b> first to <b>10 points</b> on their own turn wins.</li>
<li><b>Setup:</b> everyone places a settlement + road, then again in reverse order. Your second settlement gives you its starting resources.</li>
<li><b>Roll:</b> every tile with that number pays its resource to each touching settlement (1) or city (2).</li>
<li><b>Seven:</b> anyone holding more than 7 cards discards half. Then move the 🤠 bandit: that tile stops paying and you steal a card from a neighbor.</li>
<li><b>Build:</b> Road ${costText(COST.road)} · Settlement ${costText(COST.settlement)} (1 pt) · City ${costText(COST.city)} (2 pts) · Card ${costText(COST.dev)}</li>
<li><b>Roads</b> go between tiles or along the coast (never out in the water). A road must touch your own road, house or city, and can’t go through someone else’s house or city.</li>
<li>Settlements need your road and can’t sit right next to another building.</li>
<li><b>Trade:</b> 4-for-1 with the bank, better at harbors you settle on (3:1 or 2:1), or offer trades to other players on your turn.</li>
<li><b>Cards:</b> Knights, Road Building, Year of Plenty, Monopoly, and hidden ⭐ points. One card per turn, not the turn you buy it.</li>
<li><b>Bonuses:</b> Longest Road (5+ in a row) and Largest Army (3+ knights) are worth 2 points each. A rival house or city in the middle of your road cuts it.</li></ol>
<p class="note">Pinch or use + / − to zoom the board. Drag to move it.</p>`;
        break;
      case 'settings': {
        h = `${close}<h3>Sound &amp; help</h3>` + audioRows() + speedRow() +
          sw('sw-tipbox', store.get('tipbox') !== '0', 'Strategy tips', 'The Tips tab in the chat box') +
          sw('sw-tips', store.get('tips') !== '0', 'Tips for beginners', 'A hint line that says what to do next') +
          '<button class="big howto-cta" id="open-howto">📖 How to play</button>' +
          '<p class="note">On iPhone, sounds follow the ring/silent switch. Turn Silent mode off to hear them.</p>';
        break;
      }
      case 'menu': {
        const host = st.room && st.room.hostId === pid, page = d.page || 'main', paused = !!(st.room && st.room.paused);
        const back = '<button class="mn-back" id="mn-back" aria-label="Back to menu">← Menu</button>';
        if (page === 'audio') {
          h = `${close}${back}<h3>🔊 Audio settings</h3>` + audioRows();
        } else if (page === 'game') {
          const sm = g && g.clock ? g.clock.label : 'Off', bl = (st.room && st.room.botLevel) || 'hard';
          h = `${close}${back}<h3>⚙️ Game settings</h3>` +
            sw('sw-tipbox', store.get('tipbox') !== '0', 'Show strategy tips', 'The Tips tab in the chat box') +
            sw('sw-tips', store.get('tips') !== '0', 'Tips for beginners', 'A hint line that says what to do next') +
            sw('sw-confirm', store.get('confirmEnd') === '1', 'Confirm before ending my turn', 'Tap End turn twice so you never end by accident') +
            speedRow() +
            `<div class="snd-row"><div>Speed Mode<small>Set by the host in the lobby</small></div><b>${esc(sm)}</b></div>` +
            `<div class="snd-row"><div>Bot difficulty<small>Set by the host in the lobby</small></div><b>${esc(bl[0].toUpperCase() + bl.slice(1))}</b></div>` +
            `<div class="snd-row"><div>Game Mode<small>Set by the host in the lobby</small></div><b>${esc(modeName(g))}</b></div>` +
            `<div class="snd-row"><div>Map<small>${esc(mapNote(g))}</small></div><b>${esc(mapLabel(g))}</b></div>` +
            rulesRow(g) +
            pauseModeExplainHTML(g) +
            `<p class="note rp-note">🛣️ <b>Colorblind-friendly roads:</b> every color has its own line down the middle of its roads: ${pal.SEATS.map(x => `<span class="rp-chip" style="background:${x.hex};color:${onColorText(x.hex)}">${esc(x.name)} ${esc(({ solid: 'solid', double: 'double', dashed: 'dashed', dashdot: 'dash-dot', zigzag: 'zigzag', dotted: 'dotted' })[x.road])}</span>`).join(' ')}. Houses and cities stay plain.</p>`;
        } else if (page === 'end') {
          const ranked = g.players.slice().sort((a, b) => b.vp - a.vp);
          h = `${close}${back}<h3>🏁 End the game for everyone?</h3><p class="note">Everyone sees the final scores and the game stops. This can’t be undone.</p>` +
            `<ol class="final">${ranked.map(p => `<li style="--pc:${p.color}"><b>${esc(p.name)}</b> ${p.vp} pts</li>`).join('')}</ol>` +
            '<button class="big primary" id="mn-end-yes">End game for everyone</button><button class="big" id="mn-end-no">Keep playing</button>';
        } else if (page === 'leave') {
          h = `${close}${back}<h3>🚪 Leave the game?</h3><p class="note">A bot takes over your seat and plays for you. You can come back with the same link or room code and take it back.</p>` +
            '<button class="big primary" id="mn-leave-yes">Leave game</button><button class="big" id="mn-leave-no">Stay in the game</button>';
        } else {
          h = `${close}<h3>${paused ? '⏸ Game paused' : '☰ Menu'}</h3>` +
            (paused ? `<p class="note">${esc(st.room.paused.by)} paused the game for everyone.</p>` : '<p class="note">The game keeps going while this menu is open.</p>') +
            '<button class="big mn-item" id="mn-audio">🔊 Audio settings</button>' +
            '<button class="big mn-item" id="mn-game">⚙️ Game settings</button>' +
            '<button class="big mn-item" id="open-howto">📖 How to play</button>' +
            '<button class="big mn-item" id="mn-feedback">💬 Feedback</button>' +
            (host ? sw('sw-pause', paused, '⏸ Pause for everyone', 'Stops the turn clock and the bots until you resume') : '') +
            (host ? '<button class="big mn-item danger" id="mn-end">🏁 End game</button>' : '<button class="big mn-item danger" id="mn-leave">🚪 Leave game</button>') +
            '<button class="big primary" id="mn-resume">▶ Back to the game</button>' +
            '<p class="note credits">Emoji art: <a href="https://github.com/jdecked/twemoji" target="_blank" rel="noopener">Twemoji</a> by Twitter and contributors, CC-BY 4.0. Letters: Inter, SIL OFL.</p>';
        }
        break;
      }
      case 'log':
        h = `${close}<h3>Game log</h3><ul class="log">${g.log.slice().reverse().map(l => logLine(l, g)).join('')}</ul>`;
        break;
      case 'build': {
        const L = g.legal || {};
        const opt = (id, label, cost, ok, note, cls) => { const short = Object.keys(cost).length && !has(cost) && cls !== 'deck-empty'; if (short) { note = needText(cost); cls = ((cls || '') + ' short').trim(); } return `<button class="buildopt${cls ? ' ' + cls : ''}" id="${id}"${ok ? '' : ' disabled'}><span class="bl">${label}</span><span class="bc">${costText(cost)}</span>${note ? `<small>${note}</small>` : ''}</button>`; };
        const devCls = !g.devLeft ? 'deck-empty' : g.devLeft <= 3 ? 'deck-low' : '';
        const devNote = !g.devLeft ? 'Deck empty — no more left' : !has(COST.dev) ? 'Need sheep, wheat and ore' : g.devLeft <= 3 ? `Only ${g.devLeft} left in the deck` : `${g.devLeft} left in the deck`;
        h = `${close}<h3>Build</h3>` +
          opt('b-road', '🛤️ Road', COST.road, (L.roads || []).length > 0, !has(COST.road) ? 'Need wood + brick' : !(L.roads || []).length ? 'No open spots' : `${m && g.players[m.seat].pieces.roads} left`) +
          (g.mode === 'isles' ? opt('b-ship', '⛵ Boat', COST.ship, (L.ships || []).length > 0, !has(COST.ship) ? 'Need wood + sheep' : !(L.ships || []).length ? 'No open sea edge next to you' : `${m && g.players[m.seat].pieces.ships} left`) +
            opt('b-move', '↪️ Move a boat', {}, Object.keys(L.shipMoves || {}).length > 0, Object.keys(L.shipMoves || {}).length ? 'Free, once a turn' : 'Only the open end of a boat line') : '') +
          (g.mode === 'fishing' ? fishOpts(g, L) : '') +
          (g.mode === 'rivers' && g.coins && me() ? `<div class="fish-head">🪙 Gold coins: <b>${g.coins[me().seat]}</b> · 2 coins buy any resource${g.richest === me().seat ? ' · 👑 you are the richest (+1)' : ''}</div><div class="fish-grid">` + RES.map(r => `<button class="buildopt" data-coin="${r}"${g.coins[me().seat] >= 2 && g.step === 'main' && g.bank[r] > 0 ? '' : ' disabled'}><span class="bl">${r[0].toUpperCase() + r.slice(1)}</span><span class="bc">2 🪙</span></button>`).join('') + '</div>' : '') +
          opt('b-set', '🏠 Settlement', COST.settlement, (L.settlements || []).length > 0, !has(COST.settlement) ? 'Need wood, brick, sheep, wheat' : !(L.settlements || []).length ? 'No legal spot yet: extend a road' : '+1 point') +
          opt('b-city', '🏙️ City', COST.city, (L.cities || []).length > 0, !has(COST.city) ? 'Need 2 wheat + 3 ore' : '+1 more point, double production') +
          opt('b-dev', '🃏 Development card', COST.dev, !!L.canBuyDev, devNote, devCls);
        break;
      }
      case 'trade': {
        const tab = d.tab;
        h = `${close}<h3>Trade</h3><div class="tabs"><button id="t-bank" class="${tab === 'bank' ? 'on' : ''}">🏦 Bank & harbors</button><button id="t-ply" class="${tab === 'players' ? 'on' : ''}${g.pair ? ' off' : ''}">👥 Players${g.pair ? ' 🚫' : ''}</button></div>`;
        if (tab === 'bank') {
          h += '<p class="note">Give</p><div class="pickrow">' + RES.map(r => `<button class="pick${d.bgive === r ? ' on' : ''}" data-bg="${r}"${m.hand[r] >= m.ratios[r] ? '' : ' disabled'}>${A.mark(r, 30)}<small>${m.ratios[r]}:1</small></button>`).join('') + '</div>';
          h += '<p class="note">Get</p><div class="pickrow">' + RES.map(r => `<button class="pick${d.bget === r ? ' on' : ''}" data-bt="${r}"${g.bank[r] > 0 && r !== d.bgive ? '' : ' disabled'}>${A.mark(r, 30)}<small>${g.bank[r]}</small></button>`).join('') + '</div>';
          const ok = d.bgive && d.bget && d.bgive !== d.bget && m.hand[d.bgive] >= m.ratios[d.bgive];
          h += `<button class="big primary" id="t-bdo"${ok ? '' : ' disabled'}>${ok ? `Trade ${m.ratios[d.bgive]} ${A.mark(d.bgive, 22)} for 1 ${A.mark(d.bget, 22)}` : 'Pick what to give and get'}</button>`;
        } else if (g.pair) {
          h += '<p class="note">This is a partner turn, so trades with players are off. Use the bank or your harbors, or trade with players on your own turn.</p>';
        } else {
          h += '<p class="note">You give <small class="note-sub">(leave empty to just ask)</small></p>' + stepper('give', d.give, m.hand) + '<p class="note">You want</p>' + stepper('want', d.want);
          const hasGive = RES.some(r => d.give[r]), hasWant = RES.some(r => d.want[r]), cards = RES.reduce((a, r) => a + (m.hand[r] || 0), 0);
          const overlap = RES.some(r => d.give[r] && d.want[r]);
          const openReq = !hasGive && hasWant;
          const ok = hasWant && !overlap && (hasGive || cards > 0);
          const label = ok && openReq ? 'Send open request' : ok ? 'Offer to everyone' : openReq && !cards ? 'You need a card to trade' : 'Pick what you want';
          h += `<button class="big primary" id="t-offer"${ok ? '' : ' disabled'}>${label}</button>`;
          h += `<p class="note trade-help">${openReq ? 'Open request: “I need this, make me an offer.” Players who have it can counter-offer what they want back.' : 'Tip: leave <b>You give</b> empty to send an open “I need…” request. Anyone can counter-offer instead of accepting.'}</p>`;
        }
        break;
      }
      case 'dev': {
        const playable = (g.legal && g.legal.playable) || [];
        const counts = {};
        for (const c of (m ? m.dev : [])) { const k = c.type + (c.fresh ? ':new' : ''); counts[k] = (counts[k] || 0) + 1; }
        h = `${close}<h3>Your development cards</h3>`;
        if (!m || !m.dev.length) h += '<p class="note">No cards yet. Build one for ' + A.mark('sheep', 18) + A.mark('wheat', 18) + A.mark('ore', 18) + '.</p>';
        for (const [k, n] of Object.entries(counts)) {
          const [type, fresh] = k.split(':');
          const info = DEV[type];
          const can = !fresh && playable.includes(type);
          h += `<div class="devcard"><div class="dv-ico">${info.icon}</div><div class="dv-txt"><b>${info.name}${n > 1 ? ' ×' + n : ''}</b><small>${info.text}${fresh ? ' Bought this turn, play it next turn.' : ''}</small></div>` +
            (type === 'vp' ? '' : `<button class="primary small" data-play="${type}"${can ? '' : ' disabled'}>Play</button>`) + '</div>';
        }
        if (m && m.devPlayed) h += '<p class="note">You already played a card this turn.</p>';
        if (d.picking === 'yearOfPlenty') h += `<div class="picker"><p>Pick 2 resources: ${d.pick.map(r => A.mark(r, 22)).join(' ')}</p><div class="pickrow">${RES.map(r => `<button class="pick" data-yp="${r}"${g.bank[r] > d.pick.filter(x => x === r).length ? '' : ' disabled'}>${A.mark(r, 30)}</button>`).join('')}</div>` +
          `<button class="big primary" id="yp-go"${d.pick.length === 2 ? '' : ' disabled'}>Take them</button></div>`;
        if (d.picking === 'monopoly') h += `<div class="picker"><p>Pick a resource to take from everyone:</p><div class="pickrow">${RES.map(r => `<button class="pick" data-mo="${r}">${A.mark(r, 30)}</button>`).join('')}</div></div>`;
        break;
      }
      case 'discard': {
        const total = RES.reduce((s, r) => s + d.cards[r], 0);
        h = `<h3>Seven! Discard ${d.need} cards</h3><p class="note">You have more than 7. Pick ${d.need} to give back.</p>` + `<p class="dc-status${total === d.need ? ' done' : ''}" id="dc-status" aria-live="polite">Discard ${total} of ${d.need}</p>` + discardPicker(d.cards, m.hand) +
          `<button class="big primary" id="dc-go"${total === d.need ? '' : ' disabled'}>Discard</button>`;
        break;
      }
      case 'modeinfo':
        h = modeInfoSheetHTML(close, d.mode || (st.room && st.room.mode) || 'classic');
        break;
      case 'costs':
        h = `${close}<div class="costs-sheet">${costsHTML()}</div>`;
        break;
      case 'fishres':
        h = `${close}<h3>🐟 Pick a resource (4 fish)</h3>` + RES.map(r => `<button class="big" data-fres="${r}">${r[0].toUpperCase() + r.slice(1)}${g.bank[r] > 0 ? '' : ' (bank is out)'}</button>`).join('');
        break;
      case 'fishsteal':
        h = `${close}<h3>🐟 Steal from who? (3 fish)</h3>` + d.victims.map(v => `<button class="big" data-fvic="${v}" style="border-left:10px solid ${g.players[v].color}">${pname(v)} · ${g.players[v].cards} cards</button>`).join('');
        break;
      case 'victim':
        h = `${close}<h3>Steal from who?</h3>` + d.victims.map(v => `<button class="big" data-vic="${v}" style="border-left:10px solid ${g.players[v].color}">${pname(v)} · ${g.players[v].cards} cards</button>`).join('');
        break;
      case 'player': {
        const p = g.players[d.seat], seat = st.room.seats[d.seat] || {};
        const host = st.room.hostId === pid;
        h = `${close}<h3 style="color:${p.color}">${esc(p.name)}</h3><p>⭐ ${p.vp} points${d.seat === (m && m.seat) ? ' (counting your hidden cards)' : ''} · 🎴 ${p.cards} cards · 🃏 ${p.devCount} dev cards · 🤠 ${p.knights} knights · 🛤️ road ${g.roadLens[d.seat]}${harborBossOn(g) ? ` · ⚓ ${((g.harborPts || [])[d.seat]) || 0} harbor point${(((g.harborPts || [])[d.seat]) || 0) === 1 ? '' : 's'}${g.harborBoss && g.harborBoss.owner === d.seat ? ' (Harbor Boss)' : ''}` : ''}</p>` +
          `<p class="note">Pieces left: ${p.pieces.roads} roads, ${p.pieces.settlements} settlements, ${p.pieces.cities} cities</p>`;
        if (host && !seat.bot && !seat.connected && !seat.auto && g.phase !== 'over') h += `<button class="big" id="pl-cover">Let a bot play for ${esc(p.name)} until they’re back</button>`;
        break;
      }
      case 'over': {
        const ranked = g.players.slice().sort((a, b) => b.vp - a.vp);
        const awards = Array.isArray(g.superlatives) ? g.superlatives : [];
        const awardsHtml = awards.length
          ? `<div class="sup-block"><div class="sup-head">🏆 Island Superlatives</div><div class="sup-grid">${awards.map(a => `<div class="sup-card" style="--pc:${a.color}"><div class="sup-title">${a.icon} ${esc(a.title)}</div><div class="sup-who"><b>${esc(a.name)}</b> · ${esc(a.detail)}</div></div>`).join('')}</div></div>`
          : '';
        h = `${close}<h3>${g.endedEarly ? '🏁 Game ended' : `🏆 ${pname(g.winner)} wins!`}</h3>${g.endedEarly ? `<p class="note">The host ended the game. ${esc(pname(g.winner))} was ahead. Final scores:</p>` : ''}<ol class="final">${ranked.map((p, idx) => `<li style="--pc:${p.color}"><span>${idx === 0 ? '👑 ' : ''}${avatarHTML(p.avatar, p.color, 'xs')} <b>${esc(p.name)}</b></span><b>${p.vp} VP</b></li>`).join('')}</ol>${awardsHtml}` +
          '<div class="ov-actions">' +
          (st.room.hostId === pid ? '<button class="big primary" id="ov-again">⚡ Quick Rematch</button>' : '<p class="note">The host can start a rematch.</p>') +
          '<button class="big ov-card-btn" id="ov-card" type="button">📜 Save Winner Card (PNG)</button>' +
          '</div>' +
          '<button class="big" id="ov-home">Back to start</button>';
        break;
      }
    }
    if (!setHTML(el, h)) return;
    const on = (id, fn) => { const b = el.querySelector('#' + id); if (b) b.onclick = fn; };
    on('sx', closeSheet);
    on('mi-howto', () => { closeSheet(); openHowto(16); });
    el.querySelectorAll('[data-mode-info]').forEach(b => { b.onclick = () => openSheet('modeinfo', { mode: b.dataset.modeInfo }); });
    wireSteppers(el);
    on('sw-mute', () => audio.setMute(!audio.settings.mute));
    on('sw-confirm', () => { store.set('confirmEnd', store.get('confirmEnd') === '1' ? '0' : '1'); $('sheet')._html = null; refreshSheet(); });
    on('sw-pause', () => socket.emit('pauseGame', { on: !(st.room && st.room.paused) }));
    on('mn-audio', () => { d.page = 'audio'; refreshSheet(); });
    on('mn-game', () => { d.page = 'game'; refreshSheet(); });
    on('mn-end', () => { d.page = 'end'; refreshSheet(); });
    on('mn-leave', () => { d.page = 'leave'; refreshSheet(); });
    on('mn-back', () => { d.page = 'main'; refreshSheet(); });
    on('mn-end-no', () => { d.page = 'main'; refreshSheet(); });
    on('mn-leave-no', () => { d.page = 'main'; refreshSheet(); });
    on('mn-resume', closeSheet);
    on('mn-end-yes', () => { socket.emit('endGame'); closeSheet(); });
    on('mn-leave-yes', () => { closeSheet(); evCursor.reset(); socket.emit('leaveRoom'); store.set('code', null); st.room = null; st.game = null; history.replaceState(null, '', '/'); show('home'); });
    on('sw-sfx', () => { audio.setSfx(!audio.settings.sfx); if (audio.settings.sfx) audio.play('tap'); });
    on('sw-tipbox', () => { store.set('tipbox', store.get('tipbox') === '0' ? '1' : '0'); side.refresh(); $('sheet')._html = null; refreshSheet(); });
    on('sw-bgm', () => audio.setBgm(!audio.settings.bgm));
    on('sw-music', () => audio.setMusic(!audio.settings.music));
    el.querySelectorAll('[data-speed]').forEach(b => { b.onclick = () => { store.set('speed', b.dataset.speed); socket.emit('speed', { speed: b.dataset.speed }); }; });
    on('sw-tips', () => { store.set('tips', store.get('tips') === '0' ? '1' : '0'); refreshSheet(); if (G()) renderHint(); });
    on('snd-test', () => { audio.unlock(); audio.play('dice1'); });
    on('open-howto', () => openHowto());
    const mv = el.querySelector('#master');
    if (mv) {
      mv.oninput = () => { st.noRefresh = true; audio.setMasterVol(mv.value / 100); };
      mv.onchange = () => { st.noRefresh = false; audio.play('dice2'); };
    }
    const vol = el.querySelector('#vol');
    if (vol) {
      vol.oninput = () => { st.noRefresh = true; audio.setVolume(vol.value / 100); };
      vol.onchange = () => { st.noRefresh = false; audio.play('dice2'); };
    }
    const bgmVol = el.querySelector('#bgm-vol');
    if (bgmVol) {
      bgmVol.oninput = () => { st.noRefresh = true; audio.setBgmVol(bgmVol.value / 100); };
      bgmVol.onchange = () => { st.noRefresh = false; };
    }
    on('b-road', () => { closeSheet(); st.mode = 'road'; st.sel = null; renderGame(); });
    on('b-set', () => { closeSheet(); st.mode = 'settlement'; st.sel = null; renderGame(); });
    el.querySelectorAll('[data-fish]').forEach(b => { b.onclick = () => {
      const k = b.dataset.fish, g = G();
      if (k === 'resource') return openSheet('fishres', {});
      if (k === 'steal') { const vs = g.players.filter(p => p.seat !== me().seat && p.cards > 0).map(p => p.seat); return openSheet('fishsteal', { victims: vs }); }
      act({ type: 'useFish', use: k }); closeSheet();
    }; });
    el.querySelectorAll('[data-coin]').forEach(b => { b.onclick = () => { act({ type: 'coinTrade', res: b.dataset.coin }); closeSheet(); }; });
    el.querySelectorAll('[data-boot]').forEach(b => { b.onclick = () => { act({ type: 'passBoot', to: Number(b.dataset.boot) }); closeSheet(); }; });
    el.querySelectorAll('[data-fres]').forEach(b => { b.onclick = () => { act({ type: 'useFish', use: 'resource', res: b.dataset.fres }); closeSheet(); }; });
    el.querySelectorAll('[data-fvic]').forEach(b => { b.onclick = () => { act({ type: 'useFish', use: 'steal', victim: Number(b.dataset.fvic) }); closeSheet(); }; });
    on('b-ship', () => { closeSheet(); st.mode = 'ship'; st.sel = null; renderGame(); });
    on('b-move', () => { closeSheet(); st.mode = 'moveFrom'; st.moveFrom = undefined; st.sel = null; renderGame(); });
    on('b-city', () => { closeSheet(); st.mode = 'city'; st.sel = null; renderGame(); });
    on('b-dev', () => { act({ type: 'buyDev' }); closeSheet(); });
    on('t-bank', () => { d.tab = 'bank'; refreshSheet(); });
    on('t-ply', () => { d.tab = 'players'; refreshSheet(); });
    el.querySelectorAll('[data-bg]').forEach(b => { b.onclick = () => { d.bgive = b.dataset.bg; if (d.bget === d.bgive) d.bget = null; refreshSheet(); }; });
    el.querySelectorAll('[data-bt]').forEach(b => { b.onclick = () => { d.bget = b.dataset.bt; refreshSheet(); }; });
    on('t-bdo', () => act({ type: 'bankTrade', give: d.bgive, get: d.bget }));
    on('t-offer', () => { act({ type: 'offerTrade', give: d.give, want: d.want }); closeSheet(); });
    el.querySelectorAll('[data-play]').forEach(b => {
      b.onclick = () => {
        const t = b.dataset.play;
        if (t === 'knight') { act({ type: 'playKnight' }); closeSheet(); } else if (t === 'roadBuilding') { act({ type: 'playRoadBuilding' }); closeSheet(); } else { d.picking = t; d.pick = []; refreshSheet(); }
      };
    });
    el.querySelectorAll('[data-yp]').forEach(b => { b.onclick = () => { if (d.pick.length < 2) d.pick.push(b.dataset.yp); else d.pick = [b.dataset.yp]; refreshSheet(); }; });
    on('yp-go', () => { act({ type: 'playYearOfPlenty', res: d.pick }); closeSheet(); });
    el.querySelectorAll('[data-mo]').forEach(b => { b.onclick = () => { act({ type: 'playMonopoly', res: b.dataset.mo }); closeSheet(); }; });
    on('dc-go', () => act({ type: 'discard', cards: d.cards }));
    el.querySelectorAll('[data-vic]').forEach(b => { b.onclick = () => { act({ type: 'moveRobber', hex: d.hex, victim: Number(b.dataset.vic) }); closeSheet(); }; });
    on('pl-cover', () => { socket.emit('botCover', { seat: d.seat }); closeSheet(); });
    on('ov-again', () => { closeSheet(); st.lastLog = -1; socket.emit('rematch'); });
    on('ov-card', () => { try { downloadWinnerCard(G()); } catch (e) { toast('Could not save winner card.', true); } });
    on('ov-home', () => { closeSheet(); evCursor.reset(); socket.emit('leaveRoom'); store.set('code', null); st.room = null; st.game = null; history.replaceState(null, '', '/'); show('home'); });
  }
  function downloadWinnerCard(g) {
    if (!g || !g.players) return;
    const W = 1200, H = 630;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    // Sunlit ocean gradient background
    const bg = ctx.createRadialGradient(W * 0.72, H * 0.22, 30, W * 0.55, H * 0.5, W * 0.75);
    bg.addColorStop(0, '#ffe194');
    bg.addColorStop(0.32, '#4fb8d1');
    bg.addColorStop(0.72, '#1a5c7a');
    bg.addColorStop(1, '#0e384e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    // Subtle wave lines
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 4;
    for (let y = 480; y <= 580; y += 45) {
      ctx.beginPath();
      for (let x = 0; x <= W; x += 60) {
        const wy = y + Math.sin(x / 120) * 14;
        if (x === 0) ctx.moveTo(x, wy); else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }
    // Header pill
    ctx.fillStyle = 'rgba(14,56,78,0.68)';
    ctx.beginPath(); ctx.roundRect(56, 44, 410, 44, 22); ctx.fill();
    ctx.strokeStyle = 'rgba(255,231,163,0.6)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffe7a3';
    ctx.font = '800 20px system-ui, -apple-system, sans-serif';
    ctx.fillText('ROCH ISLAND · WINNER SCORECARD', 80, 73);
    // Winner headline
    const ranked = g.players.slice().sort((a, b) => b.vp - a.vp);
    const winP = g.players[g.winner] || ranked[0];
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 62px system-ui, -apple-system, sans-serif';
    ctx.fillText(`🏆 ${winP ? winP.name : 'Champion'} Wins!`, 56, 160);
    ctx.fillStyle = '#fff8ec';
    ctx.font = '700 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(`Mode: ${modeName(g)}  ·  ${g.players.length} Players  ·  ${g.turnNo || 0} Turns`, 56, 202);
    // Left column: Final Standings card
    ctx.fillStyle = 'rgba(255,248,236,0.95)';
    ctx.beginPath(); ctx.roundRect(56, 232, 540, 316, 22); ctx.fill();
    ctx.fillStyle = '#1b3644';
    ctx.font = '900 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('FINAL STANDINGS', 82, 272);
    ranked.slice(0, 6).forEach((p, idx) => {
      const y = 304 + idx * 38;
      ctx.fillStyle = p.color || '#1f7a4d';
      ctx.beginPath(); ctx.roundRect(82, y - 18, 10, 26, 5); ctx.fill();
      ctx.fillStyle = '#1b3644';
      ctx.font = idx === 0 ? '900 22px system-ui, -apple-system, sans-serif' : '700 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${idx + 1}. ${p.name}`, 104, y + 2);
      ctx.textAlign = 'right';
      ctx.fillStyle = idx === 0 ? '#cc3a30' : '#325060';
      ctx.fillText(`${p.vp} VP`, 566, y + 2);
      ctx.textAlign = 'left';
    });
    // Right column: Island Superlatives card
    ctx.fillStyle = 'rgba(14,56,78,0.72)';
    ctx.beginPath(); ctx.roundRect(624, 232, 520, 316, 22); ctx.fill();
    ctx.strokeStyle = 'rgba(255,231,163,0.45)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffe7a3';
    ctx.font = '900 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('ISLAND SUPERLATIVES', 652, 272);
    const sups = (g.superlatives || []).slice(0, 4);
    if (sups.length) {
      sups.forEach((a, idx) => {
        const y = 314 + idx * 56;
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 21px system-ui, -apple-system, sans-serif';
        ctx.fillText(`${a.title} — ${a.name}`, 652, y);
        ctx.fillStyle = '#d8f1f8';
        ctx.font = '600 17px system-ui, -apple-system, sans-serif';
        ctx.fillText(a.detail, 652, y + 22);
      });
    } else {
      ctx.fillStyle = '#fff8ec';
      ctx.font = '700 20px system-ui, -apple-system, sans-serif';
      ctx.fillText('A hard-fought island victory!', 652, 320);
    }
    // Footer branding
    ctx.fillStyle = '#ffe7a3';
    ctx.font = '800 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('Roch Island · rochgames.com', 56, 594);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,248,236,0.85)';
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.fillText('Play free with friends or bots — no accounts', W - 56, 594);
    ctx.textAlign = 'left';

    const url = c.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'roch-island-winner.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('Winner card saved!');
  }

    // Context attached to feedback submissions (room, phase, step) so bug reports are easier to trace.
  window.RochIslandFeedbackContext = () => {
    const g = G(), scr = ['home', 'lobby', 'game'].find(id => !$(id).classList.contains('hidden')) || '';
    return { screen: scr, roomCode: st.room ? st.room.code : undefined, phase: g ? g.phase : (st.room ? 'lobby' : undefined), step: g ? g.step : undefined, mode: g ? g.mode : undefined };
  };
  paintCosts();
})();
