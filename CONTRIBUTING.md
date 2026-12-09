# Contributing

## Requirements

- macOS on Apple Silicon
- Node from `.nvmrc` (`nvm use`)
- `brew install libmtp pkgconf` for the native helper
- `brew install poppler` for the end-to-end tests, which read the generated PDF

## Setup

```bash
npm ci
npm run dev
```

`npm ci` also activates the Git hooks. In a clone where they are missing (`git config core.hooksPath` is empty), run `npm run prepare`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Starts the app with hot reload |
| `npm run build` | Builds main, preload and renderer into `out/` |
| `npm run package` | Builds and creates an unpacked app in `release/` |
| `npm run package:dmg` | Builds and creates a DMG in `release/` |
| `npm run install:app` | Packages and installs `/Applications/Android Phone Doctor.app` |
| `npm test` | Runs unit tests (Vitest) |
| `npm run e2e` | Runs the Electron end-to-end tests (Playwright) |
| `npm run lint` | Runs ESLint |
| `npm run typecheck` | Runs the TypeScript compiler without emitting |
| `npm run format` | Formats everything with Prettier |
| `npm run ci` | Runs the same steps as CI, used by the `pre-push` hook |

`install:app` builds first and leaves the installed app untouched when the build fails. The app is signed ad hoc (`identity: "-"`).

## Architecture

- `src/main`: Electron main process. Port monitoring (`port/`), timeline store (`timeline/`), MTP copy queue and browser (`mtp/`), adb diagnostics (`adb/`), service report (`report/`), IPC.
- `src/preload`: the only bridge to the renderer. It may require only `electron`.
- `src/renderer`: React UI (sandboxed, context isolated), styles in CSS files only.
- `src/shared`: types and pure logic used by both sides (verdicts, sessions, the repository constant in `repo.ts`).
- `native/`: C helper `phone-doctor-mtp` built on libmtp. `npm run bundle:native` builds it into `release-native/` with its libraries relinked next to it. It needs `brew install libmtp pkgconf`.

## Background operation

- Closing the window hides it (`decideOnWindowClose`). The app keeps recording the timeline and keeps any copy going until an explicit quit (the tray's Quit, the app menu, Cmd+Q, logout or shutdown) ends it. Quitting cancels the copy, which stops the helper process, and stops the browsing helpers and the sleep blocker.
- The tray icon (or the dock icon) reopens the window.
- Open at login (Settings > General, `src/main/login-item.ts`) is off by default and works only in the installed app; a development run never touches the login items. Uninstall turns it off.
- Sleep is blocked (`powerSaveBlocker`) only while a copy is `running`.
- The tray icon is a template image rendered from `build/tray-icon.svg`:

```bash
rsvg-convert -w 16 -h 16 build/tray-icon.svg -o build/tray-iconTemplate.png
rsvg-convert -w 32 -h 32 build/tray-icon.svg -o build/tray-iconTemplate@2x.png
```

## Testing

- Unit tests sit next to the code as `*.spec.ts`.
- E2E tests (`e2e/`) launch the built app against fixture snapshots (`PHONE_DOCTOR_FAKE_SNAPSHOT`) and a fake helper, never real hardware. Run `npm run build` before `npm run e2e`.
- E2E tests always run headless: `PHONE_DOCTOR_HEADLESS=1`, set by `e2e/helpers.ts`, hides the window, the Dock icon and the tray icon, so they can run while you work. Run them on your own machine before every push, not only on CI. The `pre-push` hook does it for you.
- Screenshots in `docs/screenshots/` are taken the same way with fake data, so no personal data appears. `docs/banner.png` is the README banner, a 1280x640 page rendered at 2x from those screenshots.

## CI and release

- `ci.yml` runs format check, lint, typecheck, unit tests, build and e2e on every push and pull request.
- The `pre-push` hook runs the same steps through `npm run ci`, so a failing push never leaves the machine.
- `release.yml` runs on a tag matching `v*`: it builds the DMG with `npm run package:dmg` on `macos-latest` and attaches it to a GitHub Release.
- `electron-builder.yml` sets `minimumSystemVersion` to the `minos` of the bundled native binaries (check with `otool -l release-native/phone-doctor-mtp`). Raise it when the build machine changes.
- The repository name is defined once in `src/shared/repo.ts`.

## Conventions

- Code, comments and tests in American English, Conventional Commits.
- Temporary files go to `tmp/`.
