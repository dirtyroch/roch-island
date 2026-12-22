'use strict';
// Maps the server's structured game events to sounds. Pure data in, plain list out, so it can be unit tested.
// Events come from the server (state.events), so every phone hears the same game, including other players' moves.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AudioMap = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const FILES = [
    'dice1', 'dice2', 'dice3', 'get_wood', 'get_sheep', 'get_wheat', 'get_brick', 'get_ore',
    'build_road', 'build_settlement', 'build_city', 'dev_buy', 'discard', 'bandit', 'knight', 'steal',
    'trade_offer', 'trade_accept', 'trade_decline', 'bank_trade', 'your_turn', 'turn_alert', 'achievement', 'victory', 'tap', 'waves',
    'game_start',
  ];
  const LOBBY_MUSIC = ['music_inn', 'music_bard', 'music_market', 'music_feast'];
  const GAME_MUSIC = ['music_battle', 'music_explore', 'music_harvest'];
  const VICTORY_MUSIC = ['music_victory'];
  const MUSIC_FILES = LOBBY_MUSIC.concat(GAME_MUSIC, VICTORY_MUSIC);
  const PLAYLISTS = { lobby: LOBBY_MUSIC, game: GAME_MUSIC, victory: VICTORY_MUSIC };
  const RES_SOUND = { wood: 'get_wood', brick: 'get_brick', sheep: 'get_sheep', wheat: 'get_wheat', ore: 'get_ore' };
  const RES_ORDER = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
  const BUILD_SOUND = { road: 'build_road', settlement: 'build_settlement', city: 'build_city' };
  // How long each kind of event "takes" before the next one may start in the same batch (seconds).
  const SPAN = { start: 3.4, roll: 1.15, gain: 0.95, build: 0.7, victory: 0.5, win: 0.5, achieve: 0.6, seven: 1.0, turn: 0.4 };
  const MAX_BATCH = 8;

  // One event -> list of { sound, at (seconds after the event starts), vol (0..1) }
  function mapEvent(ev, me, rnd) {
    rnd = rnd || Math.random;
    const mine = (s) => s !== null && s !== undefined && s === me;
    switch (ev && ev.k) {
      case 'start': return [{ sound: 'game_start', at: 0, vol: 1 }];
      case 'roll': return [{ sound: 'dice' + (1 + Math.floor(rnd() * 3)), at: 0, vol: 1 }];
      case 'seven': return [{ sound: 'bandit', at: 0.1, vol: 0.9 }];
      case 'gain': {
        if (!mine(ev.seat)) return [];
        const list = RES_ORDER.filter(r => (ev.res || []).includes(r));
        return list.map((r, i) => ({ sound: RES_SOUND[r], at: i * 0.2, vol: 1 }));
      }
      case 'build': {
        const s = BUILD_SOUND[ev.piece];
        return s ? [{ sound: s, at: 0, vol: mine(ev.seat) ? 1 : 0.8 }] : [];
      }
      case 'devBuy': return [{ sound: 'dev_buy', at: 0, vol: mine(ev.seat) ? 1 : 0.7 }];
      case 'devPlay': return [{ sound: 'dev_buy', at: 0, vol: 0.9 }];
      // File names are swapped on purpose: bandit.mp3 is the sting for a 7 / Knight,
      // knight.mp3 is the footsteps+impact for the bandit actually moving. See AUDIO-CREDITS.md.
      case 'knight': return [{ sound: 'bandit', at: 0, vol: 1 }];
      case 'bandit': return [{ sound: 'knight', at: 0, vol: 1 }];
      case 'steal':
        // Monopoly also arrives as k:'steal', but the thief sound and animation are only for a stolen card.
        if (ev.card === 'monopoly' || ev.from == null) return [{ sound: 'dev_buy', at: 0, vol: 0.9 }];
        return [{ sound: 'steal', at: 0.15, vol: (mine(ev.to) || mine(ev.from)) ? 1 : 0.65 }];
      case 'devEmpty': return [];
      case 'discard': return [{ sound: 'discard', at: 0, vol: mine(ev.seat) ? 0.9 : 0.6 }];
      case 'tradeOffer': return [{ sound: 'trade_offer', at: 0, vol: mine(ev.seat) ? 0.7 : 1 }];
      case 'tradeCounter': return [{ sound: 'trade_offer', at: 0, vol: mine(ev.to) ? 1 : 0.7 }];
      case 'tradeDecline': return mine(ev.to) ? [{ sound: 'trade_decline', at: 0, vol: 1 }] : [];
      case 'tradeClosed': return mine(ev.seat) ? [{ sound: 'trade_decline', at: 0, vol: 0.85 }] : [];
      case 'tradeDone': return [{ sound: 'trade_accept', at: 0, vol: (mine(ev.seat) || mine(ev.with)) ? 1 : 0.7 }];
      case 'bankTrade': return [{ sound: 'bank_trade', at: 0, vol: mine(ev.seat) ? 1 : 0.7 }];
      case 'achieve': return [{ sound: 'achievement', at: 0, vol: 1 }];
      case 'win': return [{ sound: 'victory', at: 0.2, vol: 1 }];
      case 'turn': return mine(ev.seat) ? [{ sound: 'your_turn', at: 0, vol: 1 }] : [];
      default: return [];
    }
  }

  // A batch of new events -> a timeline [{ sound, at, vol }] with sensible spacing and a cap.
  function plan(events, me, rnd) {
    let evs = (events || []).slice(-MAX_BATCH);
    // a win swallows everything else except itself
    if (evs.some(e => e.k === 'win')) evs = evs.filter(e => e.k === 'win');
    const out = [];
    let cursor = 0;
    for (const ev of evs) {
      const items = mapEvent(ev, me, rnd);
      for (const it of items) out.push({ sound: it.sound, at: cursor + it.at, vol: it.vol });
      if (items.length) cursor += Math.max(SPAN[ev.k] || 0.45, items.length ? (items[items.length - 1].at + 0.35) : 0);
    }
    return out;
  }

  // Tracks which events a phone has already heard, so a refresh or reconnect never replays old ones.
  function makeCursor() {
    let last = null;
    return {
      // game: view with evN/events or null (lobby). Returns the events to play now.
      next(game, opts) {
        if (!game) { last = 0; return []; } // in the lobby: a game that starts from here is heard from its first event
        const evN = game.evN || 0;
        if (last !== null && evN < last) last = 0; // rematch / a new game replaced the old one
        if (last === null) { last = evN; return []; } // first state after load/refresh: stay quiet about the past
        const fresh = (game.events || []).filter(e => e.n > last);
        last = Math.max(last, evN);
        return fresh;
      },
      reset() { last = null; },
    };
  }

  return { FILES, MUSIC_FILES, LOBBY_MUSIC, GAME_MUSIC, VICTORY_MUSIC, PLAYLISTS, RES_SOUND, BUILD_SOUND, mapEvent, plan, makeCursor };
});
