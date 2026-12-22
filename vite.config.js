import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { ocrManifest } from './scripts/ocr-files.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const built = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);

// 앱이 새 버전이 나왔는지 물어보는 파일(src/lib/appUpdate.js)
const versionFile = {
  name: 'version-file',
  apply: 'build',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: pkg.version }) }); },
};

export default defineConfig({
  plugins: [versionFile],
  define: { __BUILD__: JSON.stringify(built), __VERSION__: JSON.stringify(pkg.version), __OCR_FILES__: JSON.stringify(ocrManifest()) },
  base: '/',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { environment: 'node', include: ['test/**/*.test.js'], testTimeout: 60000 },
});
