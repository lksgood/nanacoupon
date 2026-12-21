import { defineConfig } from 'vite';

const built = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);

export default defineConfig({
  define: { __BUILD__: JSON.stringify(built) },
  base: '/nanacoupon/',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { environment: 'node', include: ['test/**/*.test.js'], testTimeout: 60000 },
});
