# Apex OS Workday: desktop app (Windows and macOS)

A small, see-through window that shows the workday widget above every other app.
It keeps running when the browser is closed, starts with the computer, and lives
in the tray (Windows) or the menu bar (macOS). Closing the widget hides it; only
**Quit** in the tray menu ends the app.

It shows the Apex OS page `/desktop-widget`, so the widget, clock, smoke and
dialogs are the same code as in the browser. People sign in with their own Apex
login in a normal sign-in window, and stay signed in until they choose **Sign
out** in the tray menu or their Apex sign-in ends.

## Which Apex OS it opens

`apexUrl` in `package.json` decides the Apex address a build opens. It is set to
staging (`https://apex-os-frontend-staging.vercel.app`). For a production build,
change it to the production frontend address before building. The address must
use https (only `localhost` may use http).

The frontend must already be deployed with the `/desktop-widget` page, or the app
shows a blank window and keeps retrying every 15 seconds.

## Run it while developing

```powershell
npm install
npm run start:local   # opens http://localhost:3000 (run the frontend first)
npm start             # opens the address in package.json
npm test              # the app's own rules, without starting Electron
```

## Build the installers

```powershell
npm run build:win     # Windows: dist/Apex OS Workday Setup <version>.exe
```

```bash
npm run build:mac     # macOS: dist/Apex OS Workday-<version>.dmg (must run on a Mac)
```

The builds are not code-signed yet. Windows SmartScreen shows "Windows protected
your PC" (people click **More info**, then **Run anyway**), and macOS refuses to
open an unsigned app downloaded from the internet. Before giving the app to
staff:

- Windows: buy a code-signing certificate and set `CSC_LINK` and
  `CSC_KEY_PASSWORD` when building.
- macOS: join the Apple Developer Program, then set up signing and notarisation
  (`CSC_LINK`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`).

## How it is kept safe

- Only pages on the configured Apex address open inside the app. Any other link
  opens in the person's own browser.
- The widget window never leaves `/desktop-widget`. If Apex sends it to sign in,
  sign-in opens in its own window instead.
- The page can ask the app for three things only: fit the window to the widget,
  hide it, or open sign-in. The app accepts them only from the widget page on the
  configured address. The page has no other access to the computer (context
  isolation and sandbox are on).

## Settings on each computer

Window position and whether the widget is hidden are kept in `settings.json` in
the app's data folder. Starting with the computer is on from the first run; the
tray menu's **Start when the computer starts** turns it off.
