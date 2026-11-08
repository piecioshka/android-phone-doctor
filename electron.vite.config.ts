import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const DEV_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://localhost:* ws://127.0.0.1:*";

/** Dev only: the React refresh preamble and HMR styles are inline. */
function relaxDevCsp() {
  return {
    name: 'relax-dev-csp',
    apply: 'serve' as const,
    transformIndexHtml(html: string): string {
      return html.replace(
        /(http-equiv="Content-Security-Policy"\s+content=")[^"]*"/,
        `$1${DEV_CSP}"`,
      );
    },
  };
}

function git(args: string[]): string {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

export default defineConfig({
  main: {
    build: { rollupOptions: { input: resolve('src/main/index.ts') } },
  },
  preload: {
    build: { rollupOptions: { input: resolve('src/preload/index.ts') } },
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [react(), relaxDevCsp()],
    define: {
      __APP_COMMIT__: JSON.stringify(
        git(['rev-parse', '--short=7', 'HEAD']) || 'unknown',
      ),
      __APP_COMMIT_TIMESTAMP__: Number(git(['log', '-1', '--format=%ct'])) || 0,
    },
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } },
  },
});
