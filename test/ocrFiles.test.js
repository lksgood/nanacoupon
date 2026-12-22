import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { loadOcrFiles, storageUrl, OCR_CACHE } from '../src/lib/ocrFiles.js';
import { ocrEntries } from '../scripts/ocr-files.mjs';
import { uploadMissing } from '../scripts/upload-ocr.mjs';
import { ocrRunningText, ocrFailedText } from '../src/lib/ocrNote.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const bucket = 'b';
const file = (key, text, gzip) => {
  const raw = Buffer.from(text);
  const body = gzip ? gzipSync(raw) : raw;
  const sha256 = createHash('sha256').update(raw).digest('hex');
  return { key, gzip, sha256, path: `public/ocr/${sha256.slice(0, 16)}/${key}`, size: body.length, rawSize: raw.length, cdn: `https://cdn/${key}`, raw, body };
};
const engine = file('engine', 'engine'.repeat(500), true);
const kor = file('kor', 'korean data', false);
const files = [engine, kor];
const text = (b) => Buffer.from(b).toString();

// 캐시 저장소 흉내
function memCaches() {
  const m = new Map();
  const cache = {
    match: async (k) => (m.has(k) ? new Response(m.get(k)) : undefined),
    put: async (k, res) => { m.set(k, await res.arrayBuffer()); },
    keys: async () => [...m.keys()].map((k) => new Request(`https://app${k}`)),
    delete: async (req) => m.delete(new URL(req.url).pathname),
  };
  return { m, cache, open: vi.fn(async () => cache) };
}
// 저장소와 CDN 흉내. bad에 든 곳은 실패한다
const server = (bad = {}) => vi.fn(async (url) => {
  const fromStorage = url.startsWith('https://firebasestorage');
  const f = files.find((x) => url === (fromStorage ? storageUrl(bucket, x.path) : x.cdn));
  const mode = bad[fromStorage ? 'storage' : 'cdn'];
  if (mode === 'offline') throw new TypeError('Failed to fetch');
  if (mode === 'wrong') return new Response(fromStorage && f.gzip ? gzipSync(Buffer.from('x')) : 'x');
  if (mode) return new Response('', { status: mode });
  return new Response(fromStorage ? f.body : f.raw);
});

describe('글자 읽기 파일 받기', () => {
  let store;
  beforeEach(() => { store = memCaches(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

  it('처음에는 저장소에서 받아 저장하고, 다음부터는 네트워크를 쓰지 않는다', async () => {
    const get = server();
    const seen = [];
    const a = await loadOcrFiles(files, { bucket, get, store, onProgress: (n, t) => seen.push([n, t]) });
    expect(a).toMatchObject({ downloaded: true, saved: true });
    expect(a.buffers.map(text)).toEqual([engine.raw.toString(), 'korean data']);
    expect(get.mock.calls.every(([u]) => u.startsWith('https://firebasestorage'))).toBe(true);
    const total = engine.size + kor.size;
    expect(seen[0]).toEqual([0, total]);
    expect(seen.at(-1)).toEqual([total, total]);

    get.mockClear();
    const onProgress = vi.fn();
    const b = await loadOcrFiles(files, { bucket, get, store, onProgress });
    expect(b).toMatchObject({ downloaded: false, saved: true });
    expect(b.buffers.map(text)).toEqual(a.buffers.map(text));
    expect(get).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('바뀐 파일만 다시 받고 옛 파일은 지운다', async () => {
    const old = file('engine', 'old engine', true);
    await store.cache.put(`/${old.path}`, new Response(old.raw));
    await store.cache.put(`/${kor.path}`, new Response(kor.raw));
    const get = server();
    await loadOcrFiles(files, { bucket, get, store });
    expect(get).toHaveBeenCalledTimes(1);
    expect([...store.m.keys()].sort()).toEqual([`/${engine.path}`, `/${kor.path}`].sort());
  });

  it('저장본이 망가졌으면 다시 받는다', async () => {
    await store.cache.put(`/${engine.path}`, new Response(engine.raw));
    await store.cache.put(`/${kor.path}`, new Response('korean dat?'));
    const get = server();
    const r = await loadOcrFiles(files, { bucket, get, store });
    expect(get).toHaveBeenCalledTimes(1);
    expect(text(r.buffers[1])).toBe('korean data');
  });

  it.each([403, 'offline', 'wrong'])('저장소가 안 되면(%s) CDN에서 받는다', async (mode) => {
    const r = await loadOcrFiles(files, { bucket, get: server({ storage: mode }), store });
    expect(r.buffers.map(text)).toEqual([engine.raw.toString(), 'korean data']);
    expect(store.m.size).toBe(2);
  });

  it('저장소가 멈춰 있으면 기다리다 CDN으로 넘어간다', async () => {
    const ok = server();
    const get = (url, o) => (url.startsWith('https://firebasestorage')
      ? new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(new Error('abort')))) : ok(url, o));
    const r = await loadOcrFiles(files, { bucket, get, store, stallMs: 20 });
    expect(text(r.buffers[1])).toBe('korean data');
  });

  it('둘 다 안 되면 download 오류를 내고, 틀린 내용은 저장하지 않는다', async () => {
    await expect(loadOcrFiles(files, { bucket, get: server({ storage: 'offline', cdn: 'offline' }), store })).rejects.toMatchObject({ code: 'download' });
    await expect(loadOcrFiles(files, { bucket, get: server({ storage: 'wrong', cdn: 'wrong' }), store })).rejects.toMatchObject({ code: 'download' });
    expect(store.m.size).toBe(0);
  });

  it('저장할 수 없어도 읽을 수는 있고, 저장 못 했다고 알린다', async () => {
    store.cache.put = async () => { throw new Error('QuotaExceededError'); };
    expect(await loadOcrFiles(files, { bucket, get: server(), store })).toMatchObject({ downloaded: true, saved: false });
    expect(await loadOcrFiles(files, { bucket, get: server(), store: undefined })).toMatchObject({ downloaded: true, saved: false });
  });
});

describe('안내 글', () => {
  it('받는 중과 있는 파일을 쓰는 중이 다르다', () => {
    const down = ocrRunningText({ step: 'download', received: 1.2 * 1048576, total: 2.9 * 1048576 });
    expect(down).toContain('받고 있어요 (1.2\u00a0/\u00a02.9MB)');
    expect(ocrRunningText({ step: 'read', downloaded: false, saved: true })).toContain('새로 받지 않아요');
    expect(ocrRunningText({ step: 'read', downloaded: true, saved: true })).toContain('이 폰에 저장했어요');
    expect(ocrRunningText({ step: 'read', downloaded: true, saved: false })).toContain('다음에 다시 받아요');
    expect(ocrRunningText(null)).toContain('준비');
    expect(ocrFailedText('download')).not.toBe(ocrFailedText(''));
  });
});

describe('저장소에 올리기', () => {
  it('목록의 파일은 모두 공개 폴더에만 있고 주소에 버전이 들어간다', () => {
    const list = ocrEntries();
    expect(list.map((e) => e.key)).toEqual(['worker', 'core', 'coreSimd', 'coreRelaxedSimd', 'kor']);
    for (const e of list) {
      expect(e.path).toMatch(/^public\/ocr\/[0-9a-f]{16}\/[\w.-]+\.gz$/);
      expect(e.cdn).toMatch(/@\d+\.\d+\.\d+\//);
    }
  });
  it('없는 파일만 올리고, 권한 오류면 멈춘다', async () => {
    const calls = [];
    const get = async (url, o = {}) => {
      calls.push([o.method || 'GET', url]);
      if (o.method === 'POST') return new Response('{}');
      return new Response('{}', { status: url.includes('engine') ? 404 : 200 });
    };
    expect(await uploadMissing(files, 't', get)).toEqual([engine.path]);
    expect(calls.filter(([m]) => m === 'POST')).toHaveLength(1);
    await expect(uploadMissing(files, 't', async () => new Response('', { status: 403 }))).rejects.toThrow('403');
  });
  it('서비스 워커가 바뀌어도 받아 둔 파일을 남긴다', () => {
    expect(read('public/sw.js')).toContain(`const KEEP = [CACHE, '${OCR_CACHE}']`);
  });
});
