# Emoji and font credits

Every emoji in Roch Island is drawn from one bundled picture set, so it looks the same on a Tesla browser, Android,
any Windows with Chrome, and Apple devices. Nothing is loaded from a CDN: the pictures are served by our own server
from `public/emoji/`, and `public/emoji.js` swaps each emoji character for its picture as it appears on screen.

| What | Source | License |
|---|---|---|
| Emoji pictures (`public/emoji/*.svg`) | **Twemoji** v15 by Twitter, Inc. and other contributors (community fork, https://github.com/jdecked/twemoji, npm `@twemoji/svg`) | **CC-BY 4.0** (https://creativecommons.org/licenses/by/4.0/). Graphics copyright 2020 Twitter, Inc. and other contributors. Unmodified. |
| Letters (`public/fonts/*.woff2`) | **Inter** by Rasmus Andersson (variable, latin + latin-ext) | SIL Open Font License 1.1, see `public/fonts/Inter-OFL.txt` |
| Arrow, check, close, menu, send, fit and dice icons | Drawn for this game as inline SVG in `public/emoji.js` | Ours |

Credit is also shown in the in-game menu (the ☰ menu, bottom line).

## Updating the set

```
mkdir /tmp/tw && cd /tmp/tw && npm i @twemoji/svg
node tools/vendor-emoji.js /tmp/tw/node_modules/@twemoji/svg
```

The script copies only the emoji the game's code uses, plus a common chat set (faces, hands, hearts). An emoji a player
types in chat that is not bundled shows as plain text. `test/emoji.test.js` fails if any emoji in the code has no picture.
