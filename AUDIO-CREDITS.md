# Audio credits

Every sound in `public/audio/` is made from **real recordings, composed sound effects, or real instrumental music released under CC0 (public domain)**.
CC0 needs no attribution, but we credit everyone anyway. Nothing is synthesized: `tools/build-audio.py` only trims, fades,
levels, layers, applies a simple tape-style pitch shift on a few bell/impact sounds, builds one seamless wave loop, and
loudness-matches the music loops. The 25 effect/ambience files are about 273 KB (mono mp3, 40-64 kbps). The 4 music
loops are about 2.4 MB together (stereo mp3, 80 kbps).

## Sources (all CC0 1.0)

| Pack / author | Where | License |
|---|---|---|
| **Kenney**: Casino Audio, Impact Sounds, Interface Sounds, UI Audio (recorded foley: dice, cards, chips, wood, metal, glass, bells) | https://kenney.nl/assets/casino-audio , /impact-sounds , /interface-sounds , /ui-audio. Files taken unmodified from the public mirror `coco-research/coco` (`skills/coco-ads/assets/sfx/`) because kenney.nl blocked direct download from our server | CC0, stated on each Kenney pack page |
| **Wuzzy**: "Wooden dice on wodden table roll" (real dice) | https://opengameart.org/content/wooden-dice-on-wodden-table-roll | CC0 |
| **AntumDeluge**: "Sheep Baa" (from a recording by mikewest) | https://opengameart.org/content/sheep-baa | CC0 |
| **kheetor**: "tree chop fall thud" | https://opengameart.org/content/tree-chop-fall-thud | CC0 |
| **cynicmusic**: "Victory Fanfare Short" | https://opengameart.org/content/victory-fanfare-short | CC0 |
| **Fupi**: "Win Jingle" | https://opengameart.org/content/win-jingle | CC0 |
| **jasinski** (field recording "alkaibeach", packaged by qubodup): "Beach Ocean Waves" | https://opengameart.org/content/beach-ocean-waves | CC0 |
| **Vehicle**: "Fantasy Accessory SFX Library" (real coins, keys, wooden bowls, grain) | https://opengameart.org/content/fantasy-accessory-sfx-library | CC0 |
| **RandomMind**: medieval folk / tavern loops (lute, pipes, strings, hand drum) | OpenGameArt pages listed under Music below | CC0 1.0 |

## Per file

| File | When it plays | Made from |
|---|---|---|
| `dice1.mp3`, `dice2.mp3`, `dice3.mp3` | Dice rattle and roll (one of three at random) | Wuzzy wooden dice (dice1, dice3) + Kenney casino dice-shake-1/2, dice-throw-1; Vehicle dice-two-roll-02 |
| `get_wood.mp3` | You collect wood | kheetor tree chop + Kenney impactWood_medium_001 |
| `get_sheep.mp3` | You collect sheep | AntumDeluge sheep baa (real sheep recording) |
| `get_wheat.mp3` | You collect wheat | Vehicle wood-bowl-drop-grain-02 (real grain in a bowl) |
| `get_brick.mp3` | You collect brick | Kenney impactGlass_light_002/003, impactGeneric_light_000, impactMetal_medium_001 (clay-like clinks) |
| `get_ore.mp3` | You collect ore | Kenney impactMining_001, impactMetal_light_002/003 (pick on rock + metal ring) |
| `build_road.mp3` | A road is built | Kenney impactPlank_medium_001 |
| `build_settlement.mp3` | A settlement is built | Kenney impactWood_heavy_000/002, impactWood_medium_003 (hammer blows) |
| `build_city.mp3` | A city is built | Kenney impactMining_001, impactWood_heavy_001/002, impactBell_heavy_003 |
| `dev_buy.mp3` | A development card is bought or played | Kenney card-slide-2, card-place-1 |
| `discard.mp3` | A player discards after a 7 | Kenney card-place-1/2, card-fan-1 |
| `bandit.mp3` | A 7 is rolled, or a Knight is played | Kenney impactSoft_heavy_002, impactBell_heavy_000 (pitched down) |
| `knight.mp3` | The bandit is moved | Kenney impactSoft_heavy_000, impactBell_heavy_003 (pitched down), footstep_wood_001 |
| `steal.mp3` | A card is stolen | Kenney card-shove-1 + Vehicle keys-rattle-02 |
| `trade_offer.mp3` | A trade is offered | Kenney chips-handle-2, chip-lay-1 |
| `trade_accept.mp3` | A trade is made | Kenney chips-collide-1 + Vehicle coinflip-03 |
| `trade_decline.mp3` | Someone declines your offer | Vehicle wood-bowl-put-wood-08 + Kenney impactSoft_medium_001 (pitched down) |
| `bank_trade.mp3` | Trade with the bank or a harbor | Vehicle coins-shake-06, coinflip-02 |
| `your_turn.mp3` | Chime when it becomes your turn | Kenney impactBell_heavy_003 pitched up (two notes) |
| `achievement.mp3` | Longest Road / Largest Army taken | Fupi Win Jingle |
| `victory.mp3` | Someone wins the game | cynicmusic Victory Fanfare Short |
| `tap.mp3` | Button tap tick (very quiet) | Kenney UI click2 |
| `waves.mp3` | Optional island waves ambience (off by default) | jasinski beach waves, four recordings crossfaded into a seamless loop |

## Music

Four official loop versions from **RandomMind**, all [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
Credits are appreciated but not required. Each file was loudness-matched (about −18 dB RMS) and encoded as a stereo
80 kbps mp3; loop points were left intact so the player can crossfade from one track to the next.

| File | Title | Artist | License | Source |
|---|---|---|---|---|
| `music_inn.mp3` | Medieval: The Old Tower Inn (loop) | RandomMind | CC0 1.0 | https://opengameart.org/content/medieval-the-old-tower-inn |
| `music_bard.mp3` | Medieval: The Bard's Tale (loop) | RandomMind | CC0 1.0 | https://opengameart.org/content/medieval-the-bards-tale |
| `music_market.mp3` | Medieval: Market Day (loop) | RandomMind | CC0 1.0 | https://opengameart.org/content/medieval-market-day |
| `music_feast.mp3` | Medieval: King's Feast (loop) | RandomMind | CC0 1.0 | https://opengameart.org/content/medieval-kings-feast |

Music plays in the lobby and during a game after the first tap, at a gentle default volume (32%) with its own on/off
toggle and slider (`ri.bgm`, `ri.bgmVol`). Tracks shuffle without repeating the same one twice in a row, and pause
when the tab is hidden. The island-waves ambience is unchanged (optional, off by default).

## Verification

Each file was checked by RMS level (active parts sit at about -21 dB so nothing jumps out) and by spectrogram:
broadband noise bursts for impacts and dice, harmonic lines for the sheep and fanfares, and a continuous low-mid
wash for the waves. No synthesized tones are used.
Rebuild effects: `python3 tools/build-audio.py <sources-dir>` (needs ffmpeg, numpy, scipy). `<sources-dir>` holds the original files
from the sources above in `k/`, `oga/`, and `acc/sfx/`.
Rebuild music: `python3 tools/build-audio.py --music <music-dir>` where `<music-dir>` holds the official loop WAVs
(`Loop_The_Old_Tower_Inn.wav`, `Loop_The_Bards_Tale.wav`, `Loop_Market_Day.wav`, `Loop_Kings_Feast.wav`).

No seagull recording with a clear CC0 license was found, so none is included.
