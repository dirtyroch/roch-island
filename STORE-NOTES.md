# Roch Island: later App Store / Google Play wrapping (not done yet)

The web app is now an installable home-screen app (manifest, icons, service worker). The same
web code can later be wrapped as native store apps with Capacitor. Nothing below has been done.

## Accounts and fees
- Apple Developer Program: US$99 per year. Needed to publish on the App Store and to use TestFlight.
- Google Play Console: US$25 one-time developer registration. New personal accounts must run a
  closed test with at least 12 testers for 14 days before they can publish publicly (check current rules).
- A Mac with Xcode is needed to build and upload the iOS app (or a cloud Mac build service).
  Android builds work on Windows, Mac or Linux with Android Studio.

## Steps (later)
1. `npm i @capacitor/core @capacitor/cli && npx cap init "Roch Island" com.roch.island`
2. Point Capacitor at the built web files (`public/` plus the server-generated `/seat-colors.js`),
   or load the live site with `server.url = "https://roch-island.onrender.com"`. Bundling locally is
   better for review, but socket.io must then connect to the live server URL, so the client would need
   a configurable server address.
3. `npx cap add ios && npx cap add android`, then `npx cap sync`.
4. Generate store icons and splash screens from `public/icons/icon.svg` (e.g. `@capacitor/assets`).
5. In the native app, hide the web "Install app" button (it checks display-mode standalone; also
   check `Capacitor.isNativePlatform()`). The service worker is not needed inside the native shell.
6. Store listings: screenshots, description, privacy policy URL, age rating, and Apple's privacy
   "nutrition label" / Google Data safety form (the game stores only a name and settings on the device;
   chat messages pass through the server).
7. Test on TestFlight and Play internal testing, then submit for review. Mike must OK any release.

## Review notes
- Apple guideline 4.2 can reject apps that are just a website wrapper; native touches (splash,
  offline screen, share sheet) help.
- Keep play-money only and no purchases, as now.
