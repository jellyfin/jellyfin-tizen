<h1 align="center">Jellyfin for Tizen</h1>
<h3 align="center">Part of the <a href="https://jellyfin.org">Jellyfin Project</a></h3>

---

<p align="center">
<img alt="Logo Banner" src="https://raw.githubusercontent.com/jellyfin/jellyfin-ux/master/branding/SVG/banner-logo-solid.svg?sanitize=true"/>
</p>

## Remote control

| Key | Action |
| --- | --- |
| Play, Pause, Stop, ⏪ ⏩ | playback control |
| ⏮ ⏭ | previous / next item of the queue |
| Channel + / − | next / previous item of the queue (video player) |
| 0–9 | seek to 0 %–90 % (video player) |
| Red | subtitle menu (video player) by default, configurable |
| Green | audio track menu (video player) by default, configurable |
| Yellow | playback settings (video player) by default, configurable |
| Blue | search (every page) by default, configurable |
| CC, MTS | subtitle menu, audio track menu (video player) |
| Info | shows the player controls |
| Back on the home screen | puts the app in the background (instant return); *Exit* in the menu quits it (see the *Tizen* settings) |

The colour keys are on the "123" on-screen keypad of the SolarCell remotes. Each one can be given another action in the *Tizen* settings: subtitles, audio track, playback settings (speed, quality), previous or next chapter (clicks of the buttons of the video player, which jellyfin-web hides when there is nothing to choose: one audio track, no chapters), show the player controls (as Info), search (on every page, as Blue) or none (the key goes to Jellyfin Web as it is). The other actions only work in the video player.

The playback pauses while the app is in the background and resumes when it comes back. After a minute (the delay of the *Tizen* settings), a stream remuxed or transcoded by the server is played again from its position, with the same audio and subtitle tracks; the restart is given up when the app is hidden again, the player is closed or another item is played meanwhile.

### Tizen settings

*Settings* (user menu, `#/mypreferencesmenu`) has a **Tizen** entry, last of the user preferences: it opens a dialog for the remote, in sections (*Playback*, *Remote control*, *Display*, *Advanced*, *About*): Up/Down to move (the focused option is scrolled into view), Enter to toggle a checkbox, Left/Right or Enter to change a selector (round), Back to close it without leaving the page. It is in French when Jellyfin Web or the TV is in French, else in English. Each option is stored on the TV (`localStorage`: `'true'` or `'false'`, or the value of a selector; anything else is the default) and read where it is used, so a change applies at once unless said otherwise; when `localStorage` cannot write, a change applies until the app restarts.

| Section | Option | Default | Key | Effect |
| --- | --- | --- | --- | --- |
| Playback | Restart the playback after a long background | on | `tizen.restartAfterBackground` | off: after the delay below in the background, a server stream only resumes (pause and resume, position restore), no new playback is asked to the server |
| Playback | Delay before the restart | 1 min | `tizen.restartDelay` | `30000`, `60000`, `120000` or `300000` ms in the background before a server stream is played again; the server stops a converted stream after about a minute, so with 2 or 5 min such a stream may resume at a wrong position. Next background |
| Playback | Block the screen saver during the playback | on | `tizen.blockScreenSaver` | off: the adapter never calls `setScreenSaver` (the TV setting applies) and its retries stop; turned off during a playback, the screen saver it had blocked is turned on again once |
| Playback | Disable HEVC (H.265) | off | `tizen.disableHevc` | on: `hevc`/`h265` are removed from the direct play and transcoding codec lists of the device profile, and their codec profiles: the server converts HEVC to H.264. A direct play profile without codec list is kept. Next playback |
| Remote control | Red / Green / Yellow / Blue key | subtitles / audio track / playback settings / search | `tizen.keyRed`, `tizen.keyGreen`, `tizen.keyYellow`, `tizen.keyBlue` | `subtitles`, `audio`, `settings`, `previousChapter`, `nextChapter`, `osd`, `search` or `none` (see [Remote control](#remote-control)); CC and MTS are not configurable |
| Remote control | Back on the home screen keeps the app in the background | on | `tizen.backHidesApp` | when Jellyfin Web quits less than 1 s after a Back, the app is only hidden (instant return); off: it quits. *Exit* in the menu always quits |
| Display | Video resolution | panel | `tizen.maxVideoResolution` | `panel` or `1080p`. The resolution given to Jellyfin Web for the videos (`AppHost.screen()` and the `maxVideoWidth` of the profile): 1080p caps both at 1920 × 1080, so the server converts the 4K videos to 1080p. It does not change the interface, whose resolution the TV chooses (the 3840 test of `src/display.ts` only avoids scaling a UI already reported in UHD). Next playback |
| Advanced | External links | open in the TV browser | `tizen.externalLinks` | `browser` or `ignore`: nothing opens (a debug log), a link still never navigates the app window |
| Advanced | Debug logs | off | `tizenDebug` | verbose logs of the adapter in the web inspector, at once (the key that was set by hand before) |
| About | (read only) | | | app version, Tizen and Chromium versions (user agent), TV model, panel (Full HD, 4K UHD, 8K, and its resolution once known), HDR (`webapis.avinfo`), first 8 characters of the device id; a dash when the TV cannot tell |

## Project layout

The adapter (`src/`) is what this app adds to Jellyfin Web: it plugs jellyfin-web into the Tizen APIs through `window.NativeShell`. Its parts are joined, in this order, into one script, `www/tizen.js` (see [Prepare Interface](#prepare-interface)).

### Code

| File | Content |
| --- | --- |
| `src/core.ts` | Debug logs (`tizenDebug`), Tizen version, access to the TV product info |
| `src/device.ts` | Device id (hash of the TV DUID, migration of the older one), device name (TV model), app info, features declared to jellyfin-web |
| `src/display.ts` | Screen and panel resolution (UHD, 8K), read once at startup with a time limit; screen given to jellyfin-web, at most 1080p when the Tizen settings limit the videos |
| `src/profile.ts` | Playback profile fixes: PGS rendered by the TV, fMP4-HLS by default, HEVC Main10 on UHD panels, no Windows Media on Tizen 9+, no Opus in HLS; widest video at most 1920 and no HEVC when the Tizen settings ask for it |
| `src/links.ts` | External links (http/https only) opened in the TV browser, or ignored (Tizen settings) |
| `src/shell.ts` | `window.NativeShell`: init, device profile, exit (Back on the home screen hides the app), layout, screen, features |
| `src/keys.ts` | Remote keys: registration, Pause, Channel +/−, digits, colour keys (action of the Tizen settings: player button, search, player controls or none), CC/MTS, Info, Samsung keyboard Done/Cancel |
| `src/screensaver.ts` | TV screen saver off during the playback only (a call without an answer is retried after 10 s), unless turned off in the Tizen settings |
| `src/background.ts` | Pause and resume around the background (Home, multitasking), position restore, restart of a server stream after a long background (streams of the last playback report, else of the server session) |
| `src/settings.ts` | Tizen settings: options in `localStorage` (checkboxes and selectors, defaults, typed read and write, kept in memory when `localStorage` cannot write), the *Tizen* entry added to the Settings page of jellyfin-web on its `viewshow`, and its dialog (sections, selectors, About, remote keys, scroll to the focused option, Back closes it, French or English) |
| `src/main.ts` | Startup, last part: gives `window.NativeShell` to jellyfin-web first, then runs each install (logs, app info, defaults, links, settings, keys, screen saver, background) on its own, a failing one logged |
| `src/tizen-env.d.ts` | Typings of the Tizen and Samsung APIs, of the jellyfin-web objects the adapter uses |
| `config.xml`, `index.html`, `icon.png` | Tizen app: id, privileges, start page (`www/index.html`), icon |
| `jellyfin-web.build.json` | How Jellyfin Web must be built (`BROWSERSLIST`, `USE_SYSTEM_FONTS`), read by the CI, checked and printed by the build |
| `scripts/errors.ts` | Expected errors of the scripts (`UserError`): printed as one line, exit code 1 |
| `.env.example` | Local settings read by `npm run build` and `npm run deploy` from a `.env` file (Jellyfin Web dist, TV address, Tizen profile) |

### Build

`npm run build` makes `www/` (Jellyfin Web + the adapter, compiled by the build itself), packaged and signed into `Jellyfin.wgt` with Tizen Studio.

| Step | Command | File | Input → output |
| --- | --- | --- | --- |
| Jellyfin Web | `npm run build:production` (in jellyfin-web) | `.jellyfin-web-version` | Jellyfin Web release, built for Chromium 94+ (`BROWSERSLIST`) → `jellyfin-web/dist/` |
| App files | `npm run build` | `scripts/build.ts` | `dist/` + adapter → `www/` (built whole in `www.tmp/`, then swapped in through `www.old/`; `www/` kept as it was on a failure): copy without the unused files, CSP and Tizen scripts in `index.html`, PGS worker fix, fails on an unexpected Jellyfin Web or another major.minor than `.jellyfin-web-version` |
| Adapter | `npm run adapter` (`npm run build` compiles it too) | `tsconfig.json`, `scripts/adapter.ts` | `src/*.ts` → `.adapter/*.js` (`tsc`, ES2022) → `www/tizen.js` (one closure, in `PARTS` order) |
| Checks | `npm run typecheck`, `npm run test:coverage`, `npm run test:mutation` | `scripts/tsconfig.json`, `scripts/mutation.ts` | Types of `src/`, `scripts/`, `test/`; tests and coverage of `www/tizen.js`; mutants of `www/tizen.js` the adapter tests must detect |
| Version | `npm run version:set -- 12.4.3` | `scripts/set-version.ts` | `package.json`, `package-lock.json`, `config.xml` |
| Stage | `npm run stage -- .buildResult` | `scripts/stage.ts` | app files + `www/` → a fresh directory to package, with a `.staged` marker (used by deploy) |
| Package | `tizen package -t wgt` | `config.xml`, `index.html`, `icon.png` | `.buildResult/` (app files + `www/`) → `Jellyfin.wgt`, signed with the security profile |
| Deploy | `npm run deploy [-- --debug] [app.wgt]` | `scripts/deploy.ts` | adapter + stage + package (or a given WGT) → TV in Developer Mode, launched (with the web inspector) |

### Tests

`npm test` runs them all (`node --test`); `npm run test:coverage` also checks the coverage of the adapter, and `npm run test:mutation` (not part of `npm test`, about a minute) runs the adapter tests on each mutant of `test/fixtures/mutants.ts`: a mutant they do not detect is a missing test. The harness refuses a `www/tizen.js` older than `src/` (run `npm run adapter`). The adapter is tested in `test/adapter/`, with the nominal cases, the failures and each limit on both sides: one file per part, except `core` and `main` (logs, startup, failing install), tested in `shell.test.ts`, and `tizen7.test.ts`, which runs the whole adapter with the builtins of each TV.

| File | Content |
| --- | --- |
| `test/adapter/device.test.ts` | Device id: hash of the DUID, same id after a reinstall, stored id kept, migration of the base64 id, random id without DUID or crypto; generic name without model |
| `test/adapter/display.test.ts` | Full HD, UHD and 8K panels, UI already in UHD (3839/3840), display info error, 2 s time limit and late answer |
| `test/adapter/profile.test.ts` | Windows Media on Tizen 8 / 9.0, Opus in HLS, widest video per panel, HEVC Main10 and level (152/153/156), PGS and fMP4-HLS defaults, unreadable credentials |
| `test/adapter/links.test.ts` | Only http/https opened (file:, tizen:, data:, javascript:, relative, invalid refused), launch error, clicks on external links |
| `test/adapter/shell.test.ts` | Supported features (any case), layout, app name and version, adapter loaded twice, failing install, `localStorage` that throws, unreadable app version |
| `test/adapter/tizen7.test.ts` | Each TV gets only the builtins, methods and selectors of its Chromium (Tizen 7/8 none newer than Chromium 94, Tizen 10 does); Tizen 7 (Chromium 94) smoke test |
| `test/adapter/keys.test.ts` | Key registration (batch, failing batch or key), Pause, digits 0–9, Channel +/−, trusted events only, dialogs and text fields, Samsung keyboard, colour keys (default mapping, each action of the settings: player buttons, hidden chapter buttons, None, search on every page, player controls in the video player only, CC/MTS fixed, change applied at the next key), Info, Blue, Back 999/1000 ms |
| `test/adapter/screensaver.test.ts` | Off during the playback only, several media, retries after 5 s doubling up to 60 s, call without an answer (9 999/10 000 ms) and its late answer, no appcommon API |
| `test/adapter/background.test.ts` | Short background, Tizen pause 1499/1500 ms, position 5/5.5 s, long background 59 999/60 000 ms, server stream restart (streams of the report, of the session, of the URL; live TV, NaN duration, position 0, other server), waits for the session and the network, 8 attempts, restart given up (hidden again, player closed, another source), what counts as the new playback (theme song, same source, new video element), no-report warning at 29 999/30 000 ms once per playback and re-armed after a pause; media events queued as tasks (a Tizen pause whose event comes after the hide) |
| `test/adapter/settings.test.ts` | Tizen entry once on the Settings page only (shown again, new page, other pages, no list), dialog (sections, defaults, stored and unknown values, Up/Down through every option with scroll into view, Left/Right/Enter on selectors round both ways, Enter on checkboxes, pointer change, Back and Escape and Close, no key to jellyfin-web or to the Back of `src/keys.ts`, focus back on the entry), French or English, About (values, Full HD/UHD/8K, missing or throwing APIs, values shown as text), each option: debug logs at once, restart off (no PlayNow), restart delay 30 s/1 min/2 min/5 min on both sides, Back hide off (999/1000 ms), screen saver not blocked (no call, block turned off during a playback, retry cancelled), HEVC disabled (lists, codec profiles, next profile), video resolution 1080p (UHD, 8K, Full HD, smaller screen, before init), external links ignored, `localStorage` that throws |
| `test/adapter/harness.test.ts` | The harness itself: `takeErrors()`, a test that leaves an exception of the adapter unchecked fails, media elements from HTML, NodeLists and other objects of the adapter realm, a stale `www/tizen.js` |
| `test/helpers/adapter.ts` | Test harness: runs the built `www/tizen.js` (or `TIZEN_ADAPTER`) in a linkedom page with fake Tizen and Samsung APIs, remote keys, clicks, a clock moved by the test only, playback in the background. An exception of a listener or timer of the adapter fails the test, unless the test takes it (`adapter.takeErrors()`) |
| `test/fixtures/chromium.ts` | The one list of the APIs newer than Chromium 94 (with their version): what the contract test looks for in the adapter, and what the harness removes on older TVs |
| `test/helpers/profile.ts` | The device profile as jellyfin-web gets it, and the expected profiles of Tizen 8 and 9+ |
| `test/contract.test.ts`, `test/fixtures/jellyfin-web-contract.ts` | The fixture is the manifest of what the adapter relies on in Jellyfin Web, each entry a file glob and a needle; the test checks that the built Jellyfin Web still has what the adapter relies on (features, entry points, player buttons, key codes, storage keys, Settings page markup and its `viewshow`, no bare core-js import), its version, and that the adapter uses no API newer than Chromium 94 (`test/fixtures/chromium.ts`) |
| `test/scripts/build.test.ts` | `index.html` transform (CSP, Tizen scripts, refused inputs), unused files, PGS worker fix, build in a temporary directory with the adapter (output kept on a failure), swap through `www.old/` (locked `www/`: EBUSY, EPERM, EACCES; rollback), Jellyfin Web version check, `jellyfin-web.build.json` |
| `test/scripts/stage.test.ts` | Staged files and marker, fresh directory, unbuilt `www/`, refused targets (repository directories, non-empty directory without the marker, file), paths from `INIT_CWD` |
| `test/scripts/adapter.test.ts` | Adapter bundle: order of the parts, one strict mode, load guard, missing or unknown part; command line (only `PARTS` read, one-line error, `www/` created); `buildAdapter` (compile and bundle, type error) |
| `test/scripts/deploy.test.ts` | Tizen CLI and sdb failures: subcommand named in the error, exit code or error in the output |
| `test/scripts/parts.test.ts` | The parts of `src/` are `PARTS`, `main` last; only `main` runs code at load |
| `test/fixtures/mutants.ts`, `scripts/mutation.ts` | Mutants of `www/tizen.js` (part, code to find, replacement, why) and the runner of `npm run test:mutation`: each mutant applied to a copy, the adapter tests run on it (`TIZEN_ADAPTER`), a surviving mutant fails |
| `test/scripts/mutation.test.ts` | Mutant application, and every mutant still found exactly once in `www/tizen.js` (update the needle after a change of `src/`) |
| `test/scripts/set-version.test.ts` | Version limits (255, 65535, invalid forms), `config.xml` widget version only, nothing written when a file is invalid |

## Build Process
_Also look [Wiki](https://github.com/jellyfin/jellyfin-tizen/wiki)._

### Prerequisites
* Tizen Studio 6.1+ with IDE or Tizen Studio 6.1+ with CLI. See [Installing TV SDK](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html).
* Git
* Node.js 24+

### Getting Started

1. Install prerequisites.
2. Install Certificate Manager using Tizen Studio Package Manager. See [Installing Required Extensions](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html#Installing-Required-Extensions).
3. Create a **Samsung certificate** in Certificate Manager (needs a Samsung account), with the DUID of each TV in its distributor certificate. See [Creating Certificates](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html).
   > A TV (Tizen 7+, e.g. Tizen 10) only installs a WGT signed with a Samsung certificate. A Tizen certificate is only enough for the emulator.
4. Clone or download Jellyfin Tizen (this) repository.
   ```sh
   git clone https://github.com/jellyfin/jellyfin-tizen.git
   ```
5. Clone [Jellyfin Web](https://github.com/jellyfin/jellyfin-web) at the version this app is built with (`.jellyfin-web-version`).
   ```sh
   git clone -b "$(cat jellyfin-tizen/.jellyfin-web-version)" https://github.com/jellyfin/jellyfin-web.git
   ```

### Build Jellyfin Web

```sh
cd jellyfin-web
npm ci --no-audit
BROWSERSLIST="chrome >= 94" USE_SYSTEM_FONTS=1 npm run build:production
```

> You should get `jellyfin-web/dist/` directory.

> `BROWSERSLIST="chrome >= 94"` builds Jellyfin Web for the browser of the oldest supported TV (Tizen 7) instead of old desktop browsers: less code to parse at startup. The CI builds it this way.

> `USE_SYSTEM_FONTS=1` is required to discard unused fonts and to reduce the size of the app. (Since Jellyfin Web 10.9)

> Use `npm run build:development` if you want to debug the app.

If any changes are made to `jellyfin-web/`, the `jellyfin-web/dist/` directory will need to be rebuilt using the command above.

### Prepare Interface

```sh
cd jellyfin-tizen
npm ci --no-audit
npm run build                                          # Jellyfin Web from ../jellyfin-web/dist
JELLYFIN_WEB_DIR=/path/to/jellyfin-web/dist npm run build  # from another place
```

> In PowerShell, which has no `VAR=value command`, set the variables in a `.env` file (copy `.env.example`, not committed), read by `npm run build` and `npm run deploy` (`node --env-file-if-exists=.env`), or with `$env:JELLYFIN_WEB_DIR = '..\jellyfin-web\dist'` first.

> You should get `jellyfin-tizen/www/` directory.

> The `JELLYFIN_WEB_DIR` environment variable gives the location of the Jellyfin Web `dist/` (default: `../jellyfin-web/dist`; a relative path is from the repository root, wherever the command runs; it can also be set in a `.env` file, see `.env.example`). It must be a Jellyfin Web build, not a built app: the build refuses an `index.html` that already has the Tizen tags. It reads the Jellyfin Web version in the main bundle and refuses another major.minor than `.jellyfin-web-version` (`JELLYFIN_WEB_SKIP_VERSION_CHECK=1` builds it anyway, with a warning). It also checks and prints how Jellyfin Web must be built (`jellyfin-web.build.json`).

> The whole app, adapter included, is built into `www.tmp/`, which replaces `www/` only once the build succeeded (`www/` is renamed to `www.old/`, `www.tmp/` to `www/`, then `www.old/` is deleted; the previous `www/` is put back if the swap fails): a failed build leaves `www/` as it was. An expected failure (wrong input, version, a `www/` locked by another program on Windows: *close what uses www/*) prints one `Build failed: ...` line. A `www.old/` that could not be deleted is only a warning, deleted by the next build.

> `npm ci` alone is enough to run the tests of the adapter: it no longer builds `www/`.

> Files the TV never loads (legacy subtitle worker, icon font fallbacks, service worker) are left out of `www/`. The build prints the size of `www/`, and fails if Jellyfin Web changed what it patches (main bundle script, PGS worker).

If any changes are made to `jellyfin-web/dist/`, the `jellyfin-tizen/www/` directory will need to be rebuilt using the command above. `npm run build` compiles the adapter itself; `npm run adapter` rebuilds only `www/tizen.js` after a change in `src/` (tests, quick checks).

> The build is a plain Node.js script (`scripts/build.ts`, run with Node's native TypeScript support) that also builds the adapter: TypeScript 7 (`tsc`) compiles the parts of the adapter in `src/` (core, device, display, profile, links, shell, keys, screensaver, background, settings, main), and `scripts/adapter.ts` joins them, in order, into one closure, `www/tizen.js`. Use `npm run typecheck` to check types without building.

> The adapter is compiled to ES2022: it needs a TV with Tizen 7.0+ (2022 models and later).

> `npm test` runs the tests (`node --test`): the build of `index.html`, the version script, the adapter (`www/tizen.js` with fake Tizen APIs) and, once `www/` is built, a check that Jellyfin Web still has the features, entry points and player buttons the adapter relies on. `npm run test:coverage` also measures the coverage of the adapter, checked by the CI: at least 95 % of its lines, 90 % of its branches and functions. `npm run test:mutation` (not run by the CI: slow) checks that the adapter tests detect each mutant of `test/fixtures/mutants.ts`.

> The tests check the nominal cases, the failures and each limit on both sides: Tizen pause window (1499/1500 ms), long background (59 999/60 000 ms, and on both sides of each delay of the settings: 30 s, 2 min, 5 min), position restore (5/5.5 s), Back to the home screen (999/1000 ms), restart attempts (8), HEVC level (152/153/156), Tizen 9.0, display info time limit (2 s), screen saver retries (5 s doubling up to 60 s) and unanswered calls (10 s), version limits (255, 65535). An exception thrown by a listener or a timer of the adapter fails the test that did not expect it.

> Verbose logs of the adapter: *Settings* › *Tizen* › *Debug logs*, or run `localStorage.setItem('tizenDebug', 'true')` in the app inspector and restart the app.

### Build WGT

> Make sure the active Certificate Profile in Tizen Certificate Manager is your Samsung certificate: its distributor certificate lists the TVs the WGT can be installed on.

```sh
npm run stage -- .buildResult
rm .buildResult/.staged    # the staging marker is not part of the app
tizen package -t wgt -o "$PWD" -- .buildResult
```

> `tizen build-web` is broken in the Tizen Studio 6.x CLI (missing Eclipse runtime): `npm run stage` copies the app files (`config.xml`, `icon.png`, `index.html`, `www/`) to a fresh `.buildResult/` instead, which is all it did; it refuses a `www/` that is not built. As the staging directory is deleted first, inside the repository only `.buildResult` is accepted; elsewhere a missing or empty directory, or one staged before (it holds the `.staged` marker, which `npm run deploy` and the command above remove before packaging). A relative path is from the directory the command was typed in. Use an absolute output path (`-o`): Tizen Studio 6.x resolves a relative one from its own install directory.

> You should get `Jellyfin.wgt`.

## Deployment

### Quick deploy

With the TV in Developer Mode (its *Host PC IP* set to this computer) and `tizen`/`sdb` in the PATH (or `TIZEN_HOME` set to the Tizen Studio directory). `npm run deploy` builds the adapter (`src/`) first unless it is given a WGT, and reads a `.env` file when there is one (not committed), which also works in PowerShell:

```sh
# .env
TV_IP=192.168.1.50
TIZEN_HOME=C:\tizen-studio
```

```sh
TV_IP=192.168.1.50 npm run deploy                         # package www/ with the active certificate profile, install and launch
TV_IP=192.168.1.50 npm run deploy -- ~/Downloads/Jellyfin.wgt  # install a WGT built elsewhere
TV_IP=192.168.1.50 npm run deploy -- --debug                 # launch it with the web inspector: open the printed URL in Chrome
```

> `TIZEN_PROFILE` selects another security profile. The Tizen CLI output (and its password prompts, if the profile has no saved password) is shown as it comes. The WGT must be signed with a Samsung certificate whose distributor lists the TV DUID.

### Deploy to Emulator

1. Run emulator.
2. Install package.
   ```sh
   tizen install -n Jellyfin.wgt -t T-samsung-7.0-x86
   ```
   > Specify target with `-t` option. Use `sdb devices` to list them. The app needs Tizen 7.0 or later (`config.xml`).

### Deploy to TV

1. Run TV.
2. Activate Developer Mode on TV. See [Enable Developer Mode on the TV](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html#Connecting-the-TV-and-SDK).
3. Connect to TV with one of the following options:
   * Device Manager from `Tools -> Device Manager` in Tizen Studio.

   * sdb:
      ```sh
      sdb connect YOUR_TV_IP
      ```
4. Allow installs onto your TV with your Samsung certificate with one of the following options:
   > If you need to change or create a new Samsung certificate (see [Getting-Started](#getting-started) step 3), you will need to [re-build WGT](#build-wgt) once you have the Samsung certificate you'll use for the install.

   * Device Manager from `Tools -> Device Manager` in Tizen Studio:
      * Right-click on the connected device, and select `Permit to install applications`.

   * Tizen CLI:
      ```sh
      tizen install-permit -t YOUR_TV
      ```
      > Specify target with `-t` option. Use `sdb devices` to list them.

   * sdb:
      ```sh
      sdb push ~/SamsungCertificate/<PROFILE_NAME>/*.xml /home/developer
      ```
5. Install package.
   ```sh
   tizen install -n Jellyfin.wgt -t YOUR_TV
   ```
   > Specify target with `-t` option. Use `sdb devices` to list them.
