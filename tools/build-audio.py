#!/usr/bin/env python3
"""Rebuilds public/audio/*.mp3 from the original CC0 recordings listed in AUDIO-CREDITS.md.
Usage:
  python3 tools/build-audio.py <sources-dir> [out-dir]
  python3 tools/build-audio.py --music <music-dir> [out-dir]
<sources-dir> holds: k/ (Kenney ogg files), oga/ (OpenGameArt files, including rustling.ogg), acc/sfx/ (Vehicle's accessory pack wavs), fs/coinbag.mp3 (tomf_ coinBag).
<music-dir> holds the official CC0 loop WAVs, plus game/ (in-game themes) and sfx/ (start stinger sources).
Only trims, fades, gain, layering, a simple pitch shift, a seamless wave loop, and
loudness-matched music encodes are applied. No synthesis.
Needs ffmpeg, numpy, scipy."""
import subprocess, sys, os, json
import numpy as np
from scipy.io import wavfile

SR = 44100
src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'public', 'audio')
os.makedirs(out, exist_ok=True)

MUSIC_TRACKS = [
    # official loop WAVs from RandomMind (CC0) on OpenGameArt — lobby
    ('music_inn', 'Loop_The_Old_Tower_Inn.wav', None, None),
    ('music_bard', 'Loop_The_Bards_Tale.wav', None, None),
    ('music_market', 'Loop_Market_Day.wav', None, None),
    ('music_feast', 'Loop_Kings_Feast.wav', None, None),
]
# More serious in-game themes (same artist). Mid-track cuts are loudness-matched excerpts.
GAME_TRACKS = [
    ('music_battle', 'game/battle.mp3', 0.0, 70.0),
    ('music_explore', 'game/exploration.mp3', 16.0, 72.0),
    ('music_harvest', 'game/harvest.mp3', 28.0, 84.0),
    ('music_victory', 'game/victory_theme.mp3', 0.0, 31.0),
]

def load_st(rel):
    p = os.path.join(src, rel)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy().reshape(-1, 2)

def save_music(name, x, peak=-1.5, kbps=80, rms=-18.0):
    """Stereo encode for background music. Level to a common RMS so tracks sit evenly under the effects."""
    flat = np.abs(x).max(axis=1)
    act = flat > 0.02 * (np.max(flat) + 1e-9)
    cur = np.sqrt(np.mean(x[act] ** 2)) + 1e-9
    x = x * (db(rms) / cur)
    peakv = db(peak)
    if np.max(np.abs(x)) > peakv:
        x = np.tanh(x / peakv) * peakv
    wav = os.path.join('/tmp', name + '.tmp.wav')
    wavfile.write(wav, SR, (np.clip(x, -1, 1) * 32767).astype(np.int16))
    dest = os.path.join(out, name + '.mp3')
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', wav, '-ac', '2', '-codec:a', 'libmp3lame', '-b:a', f'{kbps}k', dest], check=True)
    os.remove(wav)
    return os.path.getsize(dest)

def clip_st(x, a=0.0, b=None):
    return x[int(a * SR): None if b is None else int(b * SR)]

def fade_st(x, fin=0.03, fout=0.03):
    x = x.copy()
    n = int(fin * SR); m = int(fout * SR)
    if n: x[:n] *= np.linspace(0, 1, n)[:, None]
    if m and m < len(x): x[-m:] *= np.linspace(1, 0, m)[:, None]
    return x

def encode_tracks(tracks, sizes):
    for item in tracks:
        name, rel, a, b = item if len(item) == 4 else (item[0], item[1], None, None)
        x = load_st(rel)
        if a or b: x = clip_st(x, a or 0.0, b)
        fin = 0.0 if not a else 0.04
        fout = 0.08 if b is not None else 0.0
        if fin or fout: x = fade_st(x, fin, fout)
        sizes[name] = save_music(name, x)

def encode_game_start():
    """Horn + army shout + sword clashes, about 3.5s, for the moment the game begins."""
    horn = fade(clip(load('sfx/war_horns.mp3'), 19.6, 24.0), 0.02, 0.5)
    crowd = fade(clip(load('sfx/crowd_shouting.ogg'), 8.6, 12.4), 0.05, 0.45)
    clash = lambda n: fade(load(f'sfx/sword_clash.{n}.ogg'), 0.001, 0.1)
    swipe = lambda n: fade(load(f'sfx/sword.{n}.ogg'), 0.001, 0.1)
    y = mix(
        (horn, 0.00, -1),
        (crowd, 0.16, -5),
        (clash(6), 0.10, 0),
        (swipe(9), 0.40, -1),
        (clash(7), 0.72, 0),
        (clash(1), 1.12, -1),
        (swipe(2), 1.48, -2),
        (clash(9), 1.85, -1),
        (swipe(10), 2.20, -2),
    )
    y = fade(clip(y, 0, 3.5), 0.002, 0.35)
    save('game_start', y, peak=-3.0, kbps=64, rms=-18.0)
    return os.path.getsize(os.path.join(out, 'game_start.mp3'))

def encode_music(include_lobby=True, include_game=True):
    sizes = {}
    if include_lobby: encode_tracks(MUSIC_TRACKS, sizes)
    if include_game:
        encode_tracks(GAME_TRACKS, sizes)
        sizes['game_start'] = encode_game_start()
    print(json.dumps({'music': sizes, 'total': sum(sizes.values())}, indent=2))


def load(rel):
    p = os.path.join(src, rel)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()

def clip(x, a=0.0, b=None):
    return x[int(a * SR): None if b is None else int(b * SR)]

def fade(x, fin=0.004, fout=0.03):
    x = x.copy()
    n = int(fin * SR); m = int(fout * SR)
    if n: x[:n] *= np.linspace(0, 1, n)
    if m and m < len(x): x[-m:] *= np.linspace(1, 0, m)
    return x

def pitch(x, ratio):  # resample (speed + pitch change), the way a tape would
    n = int(len(x) / ratio)
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)

def db(g): return 10 ** (g / 20)

def mix(*layers):
    """layers: (samples, start_seconds, gain_db)"""
    end = max(int(s * SR) + len(x) for x, s, g in layers)
    y = np.zeros(end, dtype=np.float32)
    for x, s, g in layers:
        i = int(s * SR); y[i:i + len(x)] += x * db(g)
    return y

def save(name, x, peak=-3.0, kbps=56, rms=-21.0):
    # level to a common loudness (active-part RMS), then a soft limiter so short clicks and long beds sit together
    act = np.abs(x) > 0.02 * np.max(np.abs(x))
    cur = np.sqrt(np.mean(x[act] ** 2)) + 1e-9
    x = x * (db(rms) / cur)
    x = np.tanh(x / db(peak)) * db(peak) if np.max(np.abs(x)) > db(peak) else x
    wav = os.path.join('/tmp', name + '.tmp.wav')
    wavfile.write(wav, SR, (x * 32767).astype(np.int16))
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', wav, '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', f'{kbps}k', os.path.join(out, name + '.mp3')], check=True)
    os.remove(wav)

# Music-only rebuild: does not need the sound-effect source packs.
if len(sys.argv) > 1 and sys.argv[1] == '--music':
    if len(sys.argv) < 3:
        sys.exit('usage: python3 tools/build-audio.py --music <music-dir> [out-dir]')
    src = sys.argv[2]
    out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(__file__), '..', 'public', 'audio')
    os.makedirs(out, exist_ok=True)
    encode_music(include_lobby=True, include_game=True)
    sys.exit(0)

if len(sys.argv) > 1 and sys.argv[1] == '--game':
    if len(sys.argv) < 3:
        sys.exit('usage: python3 tools/build-audio.py --game <music-dir> [out-dir]')
    src = sys.argv[2]
    out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(__file__), '..', 'public', 'audio')
    os.makedirs(out, exist_ok=True)
    encode_music(include_lobby=False, include_game=True)
    sys.exit(0)



K = lambda n: load(f'k/{n}.ogg')
A = lambda n: load(f'acc/sfx/{n}.wav')

# dice: real wooden dice on a wooden table (Wuzzy), a two-dice roll and Kenney's dice throws, with a shake before
save('dice1', mix((fade(clip(K('dice-shake-1'), 0, 0.7), 0.01, 0.12), 0, -9), (fade(clip(load('oga/dice3.flac'), 0, 1.3), 0.002, 0.1), 0.45, 0)))
save('dice2', mix((fade(clip(K('dice-shake-2'), 0, 0.7), 0.01, 0.12), 0, -9), (fade(clip(A('dice-two-roll-02'), 0, 0.8), 0.002, 0.1), 0.45, 0)))
save('dice3', mix((fade(clip(K('dice-shake-1'), 0.2, 0.8), 0.01, 0.12), 0, -9), (fade(K('dice-throw-1'), 0.002, 0.1), 0.45, 0), (fade(clip(load('oga/dice2.flac'), 0, 0.3), 0.002, 0.05), 0.75, -6)))

# resources collected
save('get_wood', mix((fade(clip(load('oga/chop.ogg'), 0, 0.55), 0.001, 0.12), 0, 0), (fade(K('impactWood_medium_001'), 0.001, 0.1), 0.18, -8)))
save('get_sheep', fade(clip(load('oga/sheep.ogg'), 0, 0.87), 0.003, 0.08))
save('get_wheat', fade(clip(A('wood-bowl-drop-grain-02'), 0.0, 1.2), 0.002, 0.25))
save('get_brick', mix((fade(K('impactGlass_light_002'), 0.001, 0.12), 0, 0), (fade(K('impactGeneric_light_000'), 0.001, 0.08), 0, -2), (fade(K('impactMetal_medium_001'), 0.001, 0.08), 0.17, -2), (fade(K('impactGlass_light_003'), 0.001, 0.12), 0.19, -3)))
save('get_ore', mix((fade(clip(K('impactMining_001'), 0, 0.5), 0.001, 0.15), 0, -3), (fade(K('impactMetal_light_003'), 0.001, 0.3), 0.03, -2), (fade(K('impactMetal_light_002'), 0.001, 0.15), 0.3, -6)))

# building
save('build_road', fade(clip(K('impactPlank_medium_001'), 0, 0.7), 0.001, 0.15))
save('build_settlement', mix((fade(K('impactWood_heavy_000'), 0.001, 0.1), 0, 0), (fade(K('impactWood_heavy_002'), 0.001, 0.1), 0.24, -1), (fade(K('impactWood_medium_003'), 0.001, 0.1), 0.46, -3)))
save('build_city', mix((fade(clip(K('impactMining_001'), 0, 0.8), 0.001, 0.15), 0, -2), (fade(K('impactWood_heavy_001'), 0.001, 0.1), 0.3, 0), (fade(K('impactWood_heavy_002'), 0.001, 0.1), 0.55, 0), (fade(K('impactBell_heavy_003'), 0.001, 0.4), 0.8, -14)))

# cards
save('dev_buy', mix((fade(clip(K('card-slide-2'), 0, 0.5), 0.001, 0.08), 0, 0), (fade(clip(K('card-place-1'), 0, 0.45), 0.001, 0.1), 0.38, -2)))
save('discard', mix((fade(clip(K('card-place-2'), 0, 0.4), 0.001, 0.08), 0, 0), (fade(clip(K('card-place-1'), 0, 0.4), 0.001, 0.08), 0.18, -2), (fade(clip(K('card-fan-1'), 0, 0.5), 0.001, 0.1), 0.34, -6)))

# bandit and knight
save('bandit', mix((fade(K('impactSoft_heavy_002'), 0.001, 0.1), 0, 0), (fade(clip(pitch(K('impactBell_heavy_000'), 0.6), 0, 1.6), 0.005, 0.5), 0.05, -8)))
save('knight', mix((fade(K('impactSoft_heavy_000'), 0.001, 0.1), 0, 0), (fade(clip(pitch(K('impactBell_heavy_003'), 0.75), 0, 1.0), 0.005, 0.4), 0.0, -7), (fade(K('footstep_wood_001'), 0.001, 0.08), 0.5, -4)))
save('steal', mix((fade(clip(load('oga/rustling.ogg'), 7.12, 7.70), 0.003, 0.12), 0, 0), (fade(clip(load('fs/coinbag.mp3'), 0, 0.51), 0.001, 0.08), 0.18, -1)))

# trading
save('trade_offer', mix((fade(clip(K('chips-handle-2'), 0, 0.5), 0.001, 0.1), 0, 0), (fade(K('chip-lay-1'), 0.001, 0.05), 0.35, -3)))
save('trade_accept', mix((fade(K('chips-collide-1'), 0.001, 0.1), 0, 0), (fade(clip(A('coinflip-03'), 0, 0.46), 0.001, 0.1), 0.2, -2)))
save('trade_decline', mix((fade(clip(A('wood-bowl-put-wood-08'), 0, 0.4), 0.001, 0.1), 0, 0), (fade(clip(pitch(K('impactSoft_medium_001'), 0.8), 0, 0.4), 0.001, 0.1), 0.0, -6)))
save('bank_trade', mix((fade(clip(A('coins-shake-06'), 0, 0.8), 0.002, 0.2), 0, 0), (fade(clip(A('coinflip-02'), 0, 0.24), 0.001, 0.05), 0.5, -3)))

# turn chime, achievements, victory
save('your_turn', mix((fade(clip(pitch(K('impactBell_heavy_003'), 1.5), 0, 0.55), 0.002, 0.25), 0, 0), (fade(clip(pitch(K('impactBell_heavy_003'), 2.0), 0, 0.5), 0.002, 0.25), 0.16, -4)))
save('achievement', fade(clip(load('oga/winjingle.ogg'), 0, 2.35), 0.005, 0.25), kbps=64)
save('victory', fade(clip(load('oga/fanfare.wav'), 0, 9.0), 0.01, 2.2), kbps=64)
save('tap', fade(load('k/click2.ogg'), 0.0005, 0.01), peak=-6, kbps=48, rms=-30)

# island waves: four real beach-wave recordings chained with crossfades, then made seamless
def xfade(a, b, sec):
    n = int(sec * SR)
    y = np.concatenate([a[:-n], a[-n:] * np.linspace(1, 0, n) + b[:n] * np.linspace(0, 1, n), b[n:]])
    return y
w = [load(f'oga/wave{i}.flac') for i in (1, 2, 3, 4)]
w = [x / (np.max(np.abs(x)) + 1e-9) for x in w]
seg = w[0]
for x in w[1:]: seg = xfade(seg, x, 0.6)
n = int(1.2 * SR)
loop = seg[:-n].copy()
loop[:n] = seg[:n] * np.linspace(0, 1, n) + seg[-n:] * np.linspace(1, 0, n)
save('waves', loop, peak=-6, kbps=40, rms=-30)

print(json.dumps(sorted(f for f in os.listdir(out))))
