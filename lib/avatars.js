'use strict';
// Player buddies, modeled on Rochasaurus Rex: pick an emoji, tap the big preview to shuffle.
// 16 emoji (Rex's 18 minus 🦖 and 🐲, so the picker fits two rows). The circle behind it is the player's seat color, so
// the buddy and the color stay one thing everywhere (lobby, player cards, game log).
const AVATARS = ['🦕', '🐊', '🐢', '🦎', '🐉', '🥚', '🌋', '🦴', '🌵', '🤠', '🐸', '🦊', '🐼', '🐙', '🦄', '🐧'];
// bots get a default buddy each, picked in this order
const BOT_AVATARS = ['🐙', '🦊', '🐼', '🦄', '🐧', '🐸'];
const isAvatar = (e) => typeof e === 'string' && AVATARS.includes(e);
function pickAvatar(used, rnd = Math.random, pool = AVATARS) {
  const free = pool.filter(e => !used.includes(e));
  const from = free.length ? free : pool;
  return from[Math.floor(rnd() * from.length)];
}
module.exports = { AVATARS, BOT_AVATARS, isAvatar, pickAvatar };
