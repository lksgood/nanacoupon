import { defineConfig } from 'vite';

export default defineConfig({
  base: '/nanacoupon/',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { environment: 'node', include: ['test/**/*.test.js'], testTimeout: 60000 },
});
