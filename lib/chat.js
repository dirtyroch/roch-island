'use strict';
// Room chat for Roch Island: kid-safe text, a rate limit, and quick emoji reactions.
// The server relays messages only between players of the same room; nothing is stored beyond the
// last few lines in memory for people who reconnect.
const MAX_LEN = 120;
const HISTORY = 60;
const REACTIONS = ['👍', '😂', '😮', '🎉', '👏', '😢', '🤝', '🔥'];

// Rate limit: at most 4 messages per 8 seconds, and never faster than one per 700 ms.
const RATE = { windowMs: 8000, max: 4, gapMs: 700 };

// Words masked for a game kids play. Matched on letters only (spaces, dots, dashes, digits-as-letters
// and repeated letters are folded), so "f u c k", "sh1t" and "fuuuck" are caught too.
const BAD = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'damn', 'dick', 'cock', 'pussy', 'cunt', 'slut', 'whore', 'piss', 'crap',
  'nigg', 'fagg', 'fag', 'retard', 'rape', 'porn', 'sex', 'nude', 'nazi', 'kys', 'suicide', 'kill yourself', 'killyourself',
  'stfu', 'wtf', 'dumbass', 'jackass', 'douche', 'tits', 'boob', 'penis', 'vagina', 'ass', 'weed', 'cocaine', 'drunk',
];
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '+': 't', '€': 'e' };
const norm = (ch) => LEET[ch] || ch.toLowerCase();

function clean(text) {
  let s = String(text == null ? '' : text).normalize('NFKC');
  s = s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, MAX_LEN).join('');
}

// Mask personal details and links first (phone numbers, emails, URLs), then bad words.
function mask(text) {
  let s = clean(text);
  s = s.replace(/(https?:\/\/|www\.)\S+/gi, '***').replace(/\S+@\S+\.\S+/g, '***').replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, '***');
  const chars = Array.from(s);
  // letters-only view with a map back to the original positions
  const letters = []; const pos = [];
  chars.forEach((ch, i) => {
    const n = norm(ch);
    if (/[a-z]/.test(n)) { letters.push(n); pos.push(i); }
  });
  // collapse repeats in the letters view but remember every original index each kept letter covers
  const flat = []; const cover = [];
  letters.forEach((l, k) => {
    if (flat.length && flat[flat.length - 1] === l && pos[k] === pos[k - 1] + 1) cover[cover.length - 1].push(pos[k]);
    else { flat.push(l); cover.push([pos[k]]); }
  });
  const hay = flat.join('');
  const hit = new Set();
  for (const w of BAD) {
    const needle = w.replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1');
    if (!needle) continue;
    let from = 0;
    for (;;) {
      const at = hay.indexOf(needle, from);
      if (at < 0) break;
      // short words must stand alone ("ass" but not "class"); long ones also catch things like "fuuuuck"
      const first = cover[at][0], lastIdx = cover[at + needle.length - 1].slice(-1)[0];
      const prevOrig = first === 0 ? ' ' : chars[first - 1];
      const nextOrig = lastIdx + 1 >= chars.length ? ' ' : chars[lastIdx + 1];
      const startOk = at === 0 || /[^a-z0-9]/i.test(prevOrig);
      const endOk = /[^a-z0-9]/i.test(nextOrig);
      if (needle.length >= 5 ? true : (startOk && endOk) || (needle.length === 4 && startOk)) for (let k = at; k < at + needle.length; k++) for (const p of cover[k]) hit.add(p);
      from = at + 1;
    }
  }
  if (!hit.size) return s;
  return chars.map((ch, i) => (hit.has(i) ? '*' : ch)).join('');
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
