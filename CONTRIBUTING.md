# Contributing

## Requirements

- macOS on Apple Silicon
- Node from `.nvmrc` (`nvm use`)

## Setup

```bash
npm ci
npm run dev
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Starts the app with hot reload |
| `npm run build` | Builds main, preload and renderer into `out/` |
| `npm run package` | Builds and creates an unpacked app in `release/` |
| `npm run package:dmg` | Builds and creates a DMG in `release/` |
| `npm run install:app` | Packages and installs `/Applications/Phone Doctor.app` |
| `npm test` | Runs unit tests (Vitest) |
| `npm run e2e` | Runs the Electron end-to-end tests (Playwright) |
| `npm run lint` | Runs ESLint |
| `npm run typecheck` | Runs the TypeScript compiler without emitting |
| `npm run format` | Formats everything with Prettier |
| `npm run ci` | Runs the same steps as CI, used by the `pre-push` hook |

`install:app` builds first and leaves the installed app untouched when the build fails. The app is signed ad hoc (`identity: "-"`).

## Conventions

- Code, comments and tests in American English, Conventional Commits.
- Temporary files go to `tmp/`.
