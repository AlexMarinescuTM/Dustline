import { defineConfig } from 'vitest/config';

// Unit tests (npm test). Kept apart from vite.config.ts: the tests run in Node and need neither the
// React plugin nor the dev server's proxy. Everything under test is plain TypeScript (shared/, the
// server's match logic, the client's settings parsers and sound synthesis), so no browser is needed.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
