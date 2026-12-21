import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const built = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);

export default defineConfig({
  define: { __BUILD__: JSON.stringify(built), __VERSION__: JSON.stringify(pkg.version) },
  base: '/nanacoupon/',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { environment: 'node', include: ['test/**/*.test.js'], testTimeout: 60000 },
});
