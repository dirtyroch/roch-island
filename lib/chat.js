'use strict';
// Room chat for Roch Island: cleaned text (links and personal details masked, no word filter), a rate limit, and quick emoji reactions.
// The server relays messages only between players of the same room; nothing is stored beyond the
// last few lines in memory for people who reconnect.
const MAX_LEN = 120;
const HISTORY = 60;
const REACTIONS = ['👍', '😂', '😮', '🎉', '👏', '😢', '🤝', '🔥'];

// Rate limit: at most 4 messages per 8 seconds, and never faster than one per 700 ms.
const RATE = { windowMs: 8000, max: 4, gapMs: 700 };

function clean(text) {
  let s = String(text == null ? '' : text).normalize('NFKC');
  s = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, MAX_LEN).join('');
}

// Mask personal details and links (phone numbers, emails, URLs). No word blocking: every word passes through unchanged.
function mask(text) {
  return clean(text)
    .replace(/(https?:\/\/|www\.)\S+/gi, '***')
    .replace(/\S+@\S+\.\S+/g, '***')
    .replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, '***');
}

function makeLimiter(rate = RATE) {
  const seen = new Map(); // id -> [timestamps]
  return {
    allow(id, now = Date.now()) {
      const arr = (seen.get(id) || []).filter(t => now - t < rate.windowMs);
      if (arr.length && now - arr[arr.length - 1] < rate.gapMs) { seen.set(id, arr); return false; }
      if (arr.length >= rate.max) { seen.set(id, arr); return false; }
      arr.push(now); seen.set(id, arr); return true;
    },
    forget(id) { seen.delete(id); },
  };
}

// Build a relayable chat line for a seat. Returns null for empty / invalid input.
function makeLine(room, seatIndex, input, now = Date.now()) {
  const s = room.seats[seatIndex];
  if (!s || s.bot) return null;
  const base = { n: (room.chatN = (room.chatN || 0) + 1), t: now, seat: seatIndex, name: s.name, color: s.color };
  if (input && typeof input === 'object' && input.react !== undefined) {
    if (!REACTIONS.includes(input.react)) return null;
    return Object.assign(base, { kind: 'react', emoji: input.react });
  }
  const text = mask(input && typeof input === 'object' ? input.text : input);
  if (!text || !/[^*\s]/.test(text)) return null;
  return Object.assign(base, { kind: 'msg', text });
}

function remember(room, line) {
  room.chat = room.chat || [];
  room.chat.push(line);
  if (room.chat.length > HISTORY) room.chat.splice(0, room.chat.length - HISTORY);
}

module.exports = { MAX_LEN, HISTORY, REACTIONS, RATE, clean, mask, makeLimiter, makeLine, remember };
