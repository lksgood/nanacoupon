// 사진 글자 읽기(OCR)에 쓰는 파일 목록. 앱은 jsDelivr에서 받고, 안 되면 사진 저장소(Storage)의 public/ocr/{해시}/{이름}에서 받는다.
// 경로에 내용 해시가 들어가서 파일이 바뀌면 주소도 바뀌고, 그대로면 폰이 다시 받지 않는다.
// vite.config.js(앱에 목록 넣기)와 scripts/upload-ocr.mjs(배포 때 올리기)가 같이 쓴다.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const CDN = 'https://cdn.jsdelivr.net/npm';
const version = (root, pkg) => JSON.parse(readFileSync(new URL(`node_modules/${pkg}/package.json`, root), 'utf8')).version;

// pkg/file: 라이브러리 안의 원본. gzip: 줄여서 올리고 폰에서 푼다(kor은 원래 줄여진 파일이라 그대로)
const LIST = [
  { key: 'worker', pkg: 'tesseract.js', file: 'dist/worker.min.js', gzip: true },
  // 엔진은 폰이 지원하는 것 하나만 받는다
  { key: 'core', pkg: 'tesseract.js-core', file: 'tesseract-core-lstm.wasm.js', gzip: true },
  { key: 'coreSimd', pkg: 'tesseract.js-core', file: 'tesseract-core-simd-lstm.wasm.js', gzip: true },
  { key: 'coreRelaxedSimd', pkg: 'tesseract.js-core', file: 'tesseract-core-relaxedsimd-lstm.wasm.js', gzip: true },
  { key: 'kor', pkg: '@tesseract.js-data/kor', file: '4.0.0_best_int/kor.traineddata.gz', gzip: false },
];

/** 올릴 파일들. body는 저장소에 올릴 내용, sha256은 푼 원본의 해시 */
export function ocrEntries(root = new URL('../', import.meta.url)) {
  return LIST.map(({ key, pkg, file, gzip }) => {
    const raw = readFileSync(new URL(`node_modules/${pkg}/${file}`, root));
    const sha256 = createHash('sha256').update(raw).digest('hex');
    const body = gzip ? gzipSync(raw, { level: 9 }) : raw;
    const name = file.split('/').pop() + (gzip ? '.gz' : '');
    return { key, gzip, sha256, body, path: `public/ocr/${sha256.slice(0, 16)}/${name}`, size: body.length, rawSize: raw.length, cdn: `${CDN}/${pkg}@${version(root, pkg)}/${file}` };
  });
}

/** 앱에 넣는 목록(내용은 뺀다) */
export const ocrManifest = (root) => Object.fromEntries(ocrEntries(root).map(({ key, body, ...rest }) => [key, rest]));
