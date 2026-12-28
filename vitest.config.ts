import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { modelInputs } from './scripts/modelInputs.ts';

export default defineConfig({
  plugins: [react()],
  define: modelInputs,
  test: {
    environment: 'jsdom',
    globals: false,
    include: ['src/__tests__/**/*.test.ts', 'src/__tests__/**/*.test.tsx'],
    testTimeout: 20000,
  },
});
