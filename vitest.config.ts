import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'src/**/*.spec.{ts,tsx}',
      'scripts/**/*.spec.ts',
      'native/test/**/*.spec.ts',
    ],
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.spec.{ts,tsx}'],
    },
  },
});
