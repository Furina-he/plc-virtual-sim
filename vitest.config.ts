import { defineConfig } from 'vitest/config'

export default defineConfig({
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
