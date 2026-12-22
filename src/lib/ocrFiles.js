// 글자 읽기(OCR) 파일을 받아 이 폰에 저장해 둔다. 저장해 둔 것이 있으면 네트워크를 쓰지 않는다.
// 무료 공개 서버(jsDelivr)에서 받고, 안 되면 우리 사진 저장소(Storage)에서 받는다. 어디서 받았든 해시가 맞아야 쓴다.
export const OCR_CACHE = 'nanacoupon-ocr'; // public/sw.js가 옛 저장본을 지울 때 이 이름은 남긴다
const STALL_MS = 15000; // 이만큼 아무것도 안 오면 다음 곳에서 받는다

export const storageUrl = (bucket, path) => `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media`;
const keyOf = (f) => `/${f.path}`;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const matches = async (buf, f) => buf.byteLength === f.rawSize && hex(await crypto.subtle.digest('SHA-256', buf)) === f.sha256;
const gunzip = (buf) => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

async function download(url, { get, onBytes, stallMs }) {
  const abort = new AbortController();
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => abort.abort(), stallMs); };
  alive();
  try {
    const res = await get(url, { cache: 'no-store', signal: abort.signal }); // 저장은 직접 하니 브라우저에 한 벌 더 두지 않는다
    if (!res.ok) throw new Error(`${res.status}`);
    const parts = [];
    let n = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      parts.push(value);
      n += value.length;
      onBytes(n);
    }
    return await new Blob(parts).arrayBuffer();
  } finally { clearTimeout(timer); }
}

async function fetchFile(f, { bucket, onRatio, ...rest }) {
  const sources = [
    { url: f.cdn, size: f.rawSize, unzip: false },
    { url: storageUrl(bucket, f.path), size: f.size, unzip: f.gzip },
  ];
  let last;
  for (const s of sources) {
    try {
      const got = await download(s.url, { ...rest, onBytes: (n) => onRatio(Math.min(1, n / s.size)) });
      const buf = s.unzip ? await gunzip(got) : got;
      if (!(await matches(buf, f))) throw new Error('내용이 달라요');
      return buf;
    } catch (e) { last = e; console.warn('ocr file', s.url, e); onRatio(0); }
  }
  throw Object.assign(new Error('ocr download'), { code: 'download', cause: last });
}

/**
 * 파일들을 준비한다. onProgress(받은 바이트, 받을 바이트)는 받아야 할 때만 불린다.
 * 결과: buffers(순서대로), downloaded(새로 받았는지), saved(다음에 다시 안 받아도 되는지)
 */
export async function loadOcrFiles(files, { bucket, onProgress = () => {}, get = (...a) => fetch(...a), store = globalThis.caches, stallMs = STALL_MS }) {
  const cache = await store?.open(OCR_CACHE).catch(() => null); // 저장 공간을 못 쓰면 받아서만 쓴다
  const buffers = await Promise.all(files.map(async (f) => {
    try {
      const buf = await (await cache?.match(keyOf(f)))?.arrayBuffer();
      return buf && (await matches(buf, f)) ? buf : null; // 망가진 저장본은 다시 받는다
    } catch { return null; }
  }));
  const missing = files.filter((_, i) => !buffers[i]);
  if (!missing.length) return { buffers, downloaded: false, saved: true };

  const total = missing.reduce((n, f) => n + f.size, 0);
  const ratio = new Map(missing.map((f) => [f, 0]));
  const report = () => onProgress(Math.round([...ratio].reduce((n, [f, r]) => n + r * f.size, 0)), total);
  report();
  let saved = !!cache;
  await Promise.all(files.map(async (f, i) => {
    if (buffers[i]) return;
    buffers[i] = await fetchFile(f, { bucket, get, stallMs, onRatio: (r) => { ratio.set(f, r); report(); } });
    // 하나씩 바로 저장해서, 다른 파일을 못 받아도 받은 것은 남긴다
    try { await cache?.put(keyOf(f), new Response(buffers[i])); } catch (e) { saved = false; console.warn('ocr file save', e); }
  }));
  if (saved) await dropOld(cache, files);
  return { buffers, downloaded: true, saved };
}

// 새 버전 파일로 바뀌었으면 옛 파일을 지운다
async function dropOld(cache, files) {
  try {
    const keep = new Set(files.map(keyOf));
    for (const req of await cache.keys()) if (!keep.has(decodeURIComponent(new URL(req.url, 'https://x').pathname))) await cache.delete(req);
  } catch { /* 남아 있어도 문제없다 */ }
}
