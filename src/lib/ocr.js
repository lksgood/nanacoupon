// 사진 속 글자 읽기(OCR). 이미지는 밖으로 나가지 않고 이 폰 안에서만 처리한다.
// 엔진과 한국어 데이터는 이 폰에 없을 때만 받아서 저장해 둔다(ocrFiles.js).
import { simd, relaxedSimd } from 'wasm-feature-detect';
import { storageBucket } from './firebase.js';
import { loadOcrFiles } from './ocrFiles.js';
import { isCuMark, issuerLine, markCu } from './cuMark.js';
import { cropPixels } from './image.js';

const FILES = __OCR_FILES__; // vite.config.js가 넣는다(scripts/ocr-files.mjs)

// tesseract.js가 스스로 고르는 순서와 같다
const coreKey = async () => ((await relaxedSimd()) ? 'coreRelaxedSimd' : (await simd()) ? 'coreSimd' : 'core');

let workerPromise = null;
let ready = null; // { downloaded, saved }
async function startWorker(onStatus) {
  const { buffers, ...how } = await loadOcrFiles([FILES.worker, FILES[await coreKey()], FILES.kor], {
    bucket: storageBucket,
    onProgress: (received, total) => onStatus({ step: 'download', received, total }),
  });
  onStatus({ step: 'read', ...how });
  const { createWorker } = await import('tesseract.js');
  const [worker, core, kor] = buffers;
  // 라이브러리는 주소에서 받는 방법만 있어서, 받아 둔 내용을 한 파일로 묶어 건넨다.
  // 엔진(TesseractCore)이 이미 있으면 더 받지 않고, 한국어 데이터를 받는 요청에는 저장해 둔 것을 준다.
  const korUrl = URL.createObjectURL(new Blob([kor]));
  const patch = `const load=self.fetch.bind(self);self.fetch=(u,o)=>load(String(u).endsWith('/kor.traineddata.gz')?${JSON.stringify(korUrl)}:u,o);`;
  const workerPath = URL.createObjectURL(new Blob([`(()=>{${patch}})();\n`, core, '\n;', worker], { type: 'text/javascript' }));
  try {
    const w = await createWorker('kor', 1, { workerPath, workerBlobURL: false, langPath: `${location.origin}/ocr`, cacheMethod: 'none', gzip: true });
    indexedDB.deleteDatabase('keyval-store'); // v0.26까지 라이브러리가 따로 저장하던 한국어 데이터
    ready = how;
    return w;
  } finally {
    URL.revokeObjectURL(korUrl);
    URL.revokeObjectURL(workerPath);
  }
}
function getWorker(onStatus) {
  workerPromise ||= startWorker(onStatus).catch((e) => { workerPromise = null; throw e; });
  return workerPromise;
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('ocr timeout'), { code: 'timeout' })), ms))]);

// 교환처의 CU는 한국어 데이터로 못 읽어서 그 자리의 모양을 따로 본다. 안 되면 읽은 글자 그대로 쓴다
async function withCu(blob, { text = '', blocks }) {
  try {
    const region = issuerLine(blocks);
    if (region && isCuMark(await cropPixels(blob, region))) return markCu(text);
  } catch (e) { console.warn('cu check failed', e); }
  return text;
}

// 한 번에 하나씩만 읽는다(여러 장이면 순서대로)
// onStatus: { step: 'download', received, total } 또는 { step: 'read', downloaded, saved }
let chain = Promise.resolve();
export function recognizeText(blob, { timeoutMs = 90000, onStatus = () => {} } = {}) {
  const run = async () => {
    if (ready) onStatus({ step: 'read', downloaded: false, saved: ready.saved });
    const worker = await withTimeout(getWorker(onStatus), timeoutMs);
    const { data } = await withTimeout(worker.recognize(blob, {}, { text: true, blocks: true }), timeoutMs);
    return withCu(blob, data);
  };
  const job = chain.then(run, run);
  chain = job.catch(() => {});
  return job;
}
