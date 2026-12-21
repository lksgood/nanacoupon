// 사진 속 글자 읽기(OCR). 글자 인식 엔진과 한국어 데이터는 처음 쓸 때 한 번 내려받고 이 폰에 저장해 둔다.
// 이미지는 밖으로 나가지 않고 이 폰 안에서만 처리한다. 엔진 파일은 공개 CDN에서 받는다.
const OVERRIDE = import.meta.env.VITE_OCR_BASE || ''; // 시험용: 같은 출처에 둔 파일 경로
const PATHS = OVERRIDE
  ? { workerPath: `${OVERRIDE}/worker.min.js`, corePath: `${OVERRIDE}/core`, langPath: `${OVERRIDE}/lang` }
  : {
    workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js',
    corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0',
    langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/kor@1.0.0/4.0.0_best_int',
  };

let workerPromise = null;
async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('kor', 1, { ...PATHS, gzip: true });
    })().catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('ocr timeout'), { code: 'timeout' })), ms))]);

// 한 번에 하나씩만 읽는다(여러 장이면 순서대로)
let chain = Promise.resolve();
export function recognizeText(blob, { timeoutMs = 90000 } = {}) {
  const run = async () => {
    const worker = await withTimeout(getWorker(), timeoutMs);
    const { data } = await withTimeout(worker.recognize(blob), timeoutMs);
    return data.text || '';
  };
  const job = chain.then(run, run);
  chain = job.catch(() => {});
  return job;
}
