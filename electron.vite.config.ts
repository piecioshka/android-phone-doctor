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
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } },
  },
});
