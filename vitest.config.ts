import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'apps/desktop/src'),
    },
  },
  test: {
    environment: 'node',
    include: [
      'packages/*/src/**/*.test.ts',
      'assets-pipeline/scripts/**/*.test.ts',
      'apps/desktop/**/*.test.ts',
    ],
    globals: false,
  },
})
