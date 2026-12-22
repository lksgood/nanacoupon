import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const remote = { hang: false, coupons: [], images: new Map(), putCalls: [], storage: new Map(), storageError: null };
vi.mock('../src/lib/firebase.js', () => ({
  fetchRemoteCoupons: async (_u, since = null) => {
    if (remote.hang) return new Promise(() => {});
    const rows = remote.coupons.filter((c) => since === null || c.syncedAt && c.syncedAt > since).map((c) => ({ syncedAt: null, ...c }));
    remote.fetches.push({ since, n: rows.length });
    remote.onFetch?.();
    return rows;
  },
  putRemoteCoupon: async (_u, c) => { if (remote.putError) throw remote.putError; remote.putCalls.push(c.id); remote.clock += remote.step; remote.coupons = remote.coupons.filter((x) => x.id !== c.id).concat([{ ...c, syncedAt: remote.clock }]); },
  countRemoteCoupons: async () => { remote.counts++; return remote.coupons.length; },
  fetchBundle: async () => { remote.bundleReads++; return remote.bundle; },
  putBundle: async (_u, b) => { if (remote.bundleError) throw remote.bundleError; remote.bundle = b; remote.bundlePuts++; },
  deleteBundle: async () => { remote.bundle = null; },
  fetchTidyMark: async () => remote.mark,
  raiseTidyMark: async (_u, ms) => { if (remote.markError) throw remote.markError; remote.mark = Math.max(remote.mark || 0, ms); },
  stampTombstone: async (_u, id) => { const c = remote.coupons.find((x) => x.id === id); if (!c) throw Object.assign(new Error('x'), { code: 'not-found' }); c.syncedAt = ++remote.clock; },
  deleteTombstone: async (_u, id, at) => { remote.coupons = remote.coupons.filter((x) => !(x.id === id && x.purged && x.syncedAt === at)); },
  storageUpload: async (_u, kind, name, blob) => { remote.uploading?.(); await remote.uploadGate; if (remote.uploadError) throw remote.uploadError; remote.storage.set(`${kind}:${name}`, blob); },
  storageDownload: async (_u, kind, name) => {
    remote.reads = (remote.reads || 0) + 1;
    const b = remote.storage.get(`${kind}:${name}`);
    if (!b) throw Object.assign(new Error('x'), { code: 'storage/object-not-found' });
    if (remote.storageError) throw remote.storageError;
    return b;
  },
  storageDelete: async (_u, kind, name) => { if (remote.storageError) throw remote.storageError; remote.storage.delete(`${kind}:${name}`); },
  storageList: async (_u, kind) => { if (remote.storageError) throw remote.storageError; return [...remote.storage.keys()].filter((k) => k.startsWith(kind + ':')).map((k) => k.slice(kind.length + 1)); },
  deleteOldPhotos: async () => { if (remote.chunkError) throw remote.chunkError; remote.images.clear(); remote.sweeps = (remote.sweeps || 0) + 1; },
}));

const { db } = await import('../src/lib/db.js');
const { createCoupon, purgeCoupon, updateCoupon } = await import('../src/lib/coupons.js');
const { clearLocalData, markAllUnsent } = await import('../src/lib/db.js');
const { movePhotos, photoCounts, storageProblem, forgetStorageProblem, problemText, storageName } = await import('../src/lib/photoStore.js');
const { tidyServer, KEEP_DAYS } = await import('../src/lib/tombstones.js');
const { syncNow, needsSync, setSyncTimeout, OVERLAP_MS, CHECK_EVERY_MS, TRUST_MS } = await import('../src/lib/syncRunner.js');

const blob = (t = 'image/png') => new Blob([new Uint8Array(8)], { type: t });
const img = () => ({ blob: blob(), thumb: blob('image/jpeg'), mimeType: 'image/png', sizeBytes: 8, width: 1, height: 1, sha256: 'h' + Math.random() });

beforeEach(async () => {
  await db.coupons.clear(); await db.images.clear(); await db.settings.clear();
  remote.coupons = []; remote.images = new Map(); remote.putCalls = []; remote.hang = false; remote.storage = new Map(); remote.storageError = null; remote.uploadError = null; remote.uploadGate = null; remote.uploading = null; remote.chunkError = null; remote.sweeps = 0; remote.reads = 0; remote.fetches = []; remote.counts = 0; remote.bundle = null; remote.bundleReads = 0; remote.bundlePuts = 0; remote.bundleError = null; remote.clock = Date.now(); remote.step = 1; remote.mark = null; remote.markError = null; remote.putError = null; remote.onFetch = null; setSyncTimeout(55000);
});

describe('동기화 실행', () => {
  it('새 쿠폰은 서버로 올라가고 dirty가 풀린다(이미지 포함)', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    const r = await syncNow('u1');
    expect(r.failed).toEqual([]);
    expect(remote.coupons.map((x) => x.id)).toEqual([c.id]);
    expect((await db.coupons.get(c.id)).dirty).toBe(0);
  });
  it('앱을 지운 뒤 새 기기: 쿠폰과 이미지를 받아온다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    await syncNow('u1'); await movePhotos('u1');
    await db.coupons.clear(); await db.images.clear();
    const r = await syncNow('u1');
    expect(r.failed).toEqual([]);
    expect((await db.coupons.get(c.id)).productName).toBe('a');
    expect(await db.images.get(c.imageId)).toBeTruthy();
  });
  it('이미지를 못 받아도 쿠폰은 목록에 들어오고, 나중에 이미지가 생기면 채워진다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    await syncNow('u1'); await movePhotos('u1');
    await db.coupons.clear(); await db.images.clear();
    const kept = remote.storage; remote.storage = new Map();
    const r1 = await syncNow('u1');
    expect(r1.failed).toEqual([]); // 이미지가 서버에 아직 없는 것은 오류가 아니라 대기
    expect(r1.pendingImages).toBe(1);
    expect((await db.coupons.get(c.id)).productName).toBe('a');
    expect(await db.images.get(c.imageId)).toBeUndefined();
    remote.storage = kept;
    const r2 = await syncNow('u1');
    expect(r2.failed).toEqual([]);
    expect(await db.images.get(c.imageId)).toBeTruthy();
  });
  it('영구 삭제는 서버 이미지도 지우고 삭제 기록을 남긴다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    await syncNow('u1'); await movePhotos('u1');
    await purgeCoupon(c.id);
    await syncNow('u1'); await movePhotos('u1');
    expect(remote.storage.size).toBe(0);
    expect(remote.coupons.find((x) => x.id === c.id).purged).toBe(true);
  });
  it('로그인 안 했으면 건너뛴다, 동시에 두 번 불러도 한 번만 돈다', async () => {
    expect((await syncNow(null)).skipped).toBe(true);
    await createCoupon({ fields: { productName: 'a' } });
    const [a, b] = [syncNow('u1'), syncNow('u1')];
    expect(a).toBe(b);
    await a;
    expect(remote.putCalls.length).toBe(1);
  });
  it('서버가 멈추면 시간이 지나 오류로 끝나고, 그 뒤 동기화가 다시 된다', async () => {
    setSyncTimeout(50);
    remote.hang = true;
    await expect(syncNow('u1')).rejects.toMatchObject({ code: 'timeout' });
    remote.hang = false;
    await createCoupon({ fields: { productName: 'a' } });
    const r = await syncNow('u1');
    expect(r.failed).toEqual([]);
    expect(remote.coupons.length).toBe(1);
  });
  it('다른 기기에서 상품 이미지를 다시 골랐으면 썸네일만 새로 받는다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    await syncNow('u1'); await movePhotos('u1');
    // 다른 기기가 서버의 썸네일과 번호를 바꿨다
    const newThumb = new Blob([new Uint8Array(3)], { type: 'image/jpeg' });
    remote.storage.set(`thumbs:${c.imageId}.r1`, newThumb);
    remote.coupons = remote.coupons.map((x) => (x.id === c.id ? { ...x, thumbRev: 1, updatedAt: x.updatedAt + 10, syncedAt: ++remote.clock } : x));
    const r = await syncNow('u1');
    expect(r.failed).toEqual([]);
    const row = await db.images.get(c.imageId);
    expect(row.thumb.size).toBe(3);
    expect(row.thumbRev).toBe(1);
  });
});

// 사진 내용이 서로 달라야 "같은지 확인"이 의미가 있다
const photo = (n, size = 8) => ({ ...img(), blob: new Blob([new Uint8Array(size).fill(n)], { type: 'image/png' }), thumb: new Blob([new Uint8Array(4).fill(n)], { type: 'image/jpeg' }) });
const denied = () => Object.assign(new Error('cors'), { code: 'storage/retry-limit-exceeded' });
const wipePhone = async () => { await db.coupons.clear(); await db.images.clear(); };

describe('사진을 Storage로 옮기기', () => {
  it('동기화 뒤 Storage에만 올리고 받아서 확인한다. Firestore에는 사진을 올리지 않는다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await movePhotos('u1');
    expect([...remote.storage.keys()].sort()).toEqual([`images:${c.imageId}`, `thumbs:${c.imageId}`]);
    expect(remote.images.size).toBe(0);
    expect(await photoCounts()).toEqual({ total: 1, stored: 1, unsent: 0 });
    expect(await storageProblem()).toBeNull();
  });
  it('Firestore의 옛 사진은 모든 사진이 Storage에 있는 것을 확인한 뒤 한 번만 지운다', async () => {
    remote.images.set('images:old', blob());
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    remote.storageError = denied();
    await syncNow('u1'); await movePhotos('u1');
    expect(remote.images.size).toBe(1);
    remote.storageError = null; await forgetStorageProblem();
    remote.chunkError = new Error('offline');
    await movePhotos('u1').catch(() => {});
    expect(remote.images.size).toBe(1);
    remote.chunkError = null;
    await movePhotos('u1'); await movePhotos('u1');
    expect([remote.images.size, remote.sweeps]).toEqual([0, 1]);
  });
  it('사진을 못 받은 쿠폰이 있으면 옛 사진을 지우지 않는다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1');
    await db.images.delete(a.imageId);
    await movePhotos('u1');
    expect(remote.sweeps).toBe(0);
  });
  it('삭제 기록은 불러온 쿠폰 수에 넣지 않는다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await createCoupon({ fields: { productName: 'b' }, image: photo(2) });
    await syncNow('u1'); await movePhotos('u1');
    await purgeCoupon(a.id); await syncNow('u1');
    await wipePhone();
    expect((await syncNow('u1')).pulled).toBe(1);
  });
  it('앱을 지운 뒤: Storage에서 돌아오고 이미 옮긴 것으로 센다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(7) });
    await syncNow('u1'); await movePhotos('u1');
    await wipePhone();
    const r = await syncNow('u1');
    expect([r.failed, r.pendingImages]).toEqual([[], 0]);
    const row = await db.images.get(c.imageId);
    expect(new Uint8Array(await row.blob.arrayBuffer())[0]).toBe(7);
    expect(row.stored).toBe(1);
  });
  it('Storage가 막혀도 앱을 지운 뒤 쿠폰은 돌아오고, 풀리면 사진도 돌아온다', async () => {
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await createCoupon({ fields: { productName: 'b' }, image: photo(2) });
    await syncNow('u1'); await movePhotos('u1');
    await wipePhone(); remote.storageError = denied(); remote.reads = 0;
    const r = await syncNow('u1');
    expect([r.failed, r.pendingImages, r.pulled]).toEqual([[], 2, 2]);
    expect(remote.reads).toBe(1); // 한 번 막히면 사진마다 기다리지 않는다
    remote.storageError = null; await forgetStorageProblem();
    expect((await syncNow('u1')).pendingImages).toBe(0);
    expect((await photoCounts()).stored).toBe(2);
  });
  it('올라가지만 받기가 안 되면 옮긴 것으로 세지 않고, 풀린 뒤 이어서 옮긴다', async () => {
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1');
    remote.storageError = denied();
    await movePhotos('u1');
    expect((await photoCounts()).stored).toBe(0);
    remote.storageError = null;
    await movePhotos('u1'); // 쉬는 중
    expect((await photoCounts()).stored).toBe(0);
    await forgetStorageProblem(); await movePhotos('u1');
    expect((await photoCounts()).stored).toBe(1);
  });
  it('권한이 없어 올리기가 막혀도 쿠폰 동기화는 성공한다', async () => {
    remote.uploadError = Object.assign(new Error('x'), { code: 'storage/unauthorized' });
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    expect((await syncNow('u1')).failed).toEqual([]);
    await movePhotos('u1');
    expect(problemText((await storageProblem()).code)).toMatch(/권한/);
  });
  it('Storage의 내용이 다르면 원본으로 다시 올린다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); remote.storageError = denied(); await movePhotos('u1');
    remote.storageError = null; await forgetStorageProblem();
    remote.storage.set(`images:${c.imageId}`, new Blob([new Uint8Array(8).fill(9)]));
    await movePhotos('u1');
    expect((await storageProblem()).code).toBe('storage/mismatch');
    await forgetStorageProblem(); await movePhotos('u1');
    expect((await photoCounts()).stored).toBe(1);
    expect(new Uint8Array(await remote.storage.get(`images:${c.imageId}`).arrayBuffer())[0]).toBe(1);
  });
  it('영구 삭제는 Storage 사진(다시 고른 그림 포함)도 지우고 다른 사진은 남긴다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    const b = await createCoupon({ fields: { productName: 'b' }, image: photo(2) });
    await syncNow('u1'); await movePhotos('u1');
    remote.storage.set(`thumbs:${a.imageId}.r2`, blob());
    await purgeCoupon(a.id); await syncNow('u1'); await movePhotos('u1');
    expect([...remote.storage.keys()].sort()).toEqual([`images:${b.imageId}`, `thumbs:${b.imageId}`]);
  });
  it('Storage가 막힌 동안 지운 쿠폰은 삭제가 바로 되고, 사진은 풀린 뒤 지운다(로그아웃으로 폰을 비워도)', async () => {
    const a = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await movePhotos('u1');
    remote.storageError = denied();
    await purgeCoupon(a.id);
    expect((await syncNow('u1')).failed).toEqual([]);
    expect(remote.coupons[0].purged).toBe(true);
    await movePhotos('u1');
    expect(remote.storage.size).toBe(2);
    await clearLocalData(); remote.storageError = null;
    await movePhotos('u1');
    expect(remote.storage.size).toBe(0);
  });
  it('로그아웃하며 폰을 비워도 서버 사진은 지우지 않는다', async () => {
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await movePhotos('u1');
    const p = movePhotos('u1');
    await clearLocalData(); await p; await movePhotos('u1');
    await syncNow('u1'); await movePhotos('u1');
    expect(await photoCounts()).toEqual({ total: 1, stored: 1, unsent: 0 });
  });
  it('서버 데이터를 지운 뒤 다시 로그인하면 남은 사진을 새로 올린다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await movePhotos('u1');
    remote.coupons = []; remote.images.clear(); remote.storage.clear();
    await markAllUnsent();
    await syncNow('u1'); await movePhotos('u1');
    expect([remote.images.size, remote.storage.size]).toEqual([0, 2]);
    expect(remote.coupons[0].id).toBe(c.id);
  });
  it('받기가 막힌 동안 등록한 새 사진도 Storage에 올라가고, 풀리면 새 폰에서 돌아온다', async () => {
    remote.storageError = denied();
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await movePhotos('u1');
    const b = await createCoupon({ fields: { productName: 'b' }, image: photo(2) });
    await syncNow('u1'); await movePhotos('u1');
    expect(remote.storage.size).toBe(4);
    expect(await photoCounts()).toEqual({ total: 2, stored: 0, unsent: 0 });
    await wipePhone();
    expect((await syncNow('u1')).pendingImages).toBe(2);
    remote.storageError = null; await forgetStorageProblem();
    expect((await syncNow('u1')).pendingImages).toBe(0);
    expect(await db.images.get(b.imageId)).toBeTruthy();
  });
  it('옮기는 중에 등록한 사진도 이어서 올린다', async () => {
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1');
    let release;
    remote.uploadGate = new Promise((r) => { release = r; }); // 첫 사진을 올리는 중에 멈춰 둔다
    const started = new Promise((r) => { remote.uploading = r; });
    const p = movePhotos('u1');
    await started;
    await createCoupon({ fields: { productName: 'b' }, image: photo(2) });
    movePhotos('u1');
    release();
    await p;
    expect((await photoCounts()).stored).toBe(2);
  });
  it('올리지 못한 사진은 이 폰에만 있는 것으로 센다(로그아웃 경고)', async () => {
    remote.uploadError = Object.assign(new Error('x'), { code: 'storage/unauthorized' });
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await movePhotos('u1');
    expect((await photoCounts()).unsent).toBe(1);
  });
  it('다시 고른 상품 그림이 아직 안 올라왔으면 기다렸다가 받는다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await movePhotos('u1');
    remote.coupons = remote.coupons.map((x) => ({ ...x, thumbRev: 1, updatedAt: x.updatedAt + 10, syncedAt: ++remote.clock }));
    expect((await syncNow('u1')).pendingImages).toBe(1);
    expect((await db.images.get(c.imageId)).thumbRev || 0).toBe(0);
    remote.storage.set(`thumbs:${storageName('thumbs', c.imageId, 1)}`, new Blob([new Uint8Array(3)]));
    await syncNow('u1');
    expect((await db.images.get(c.imageId)).thumb.size).toBe(3);
  });
});

const DAY = 24 * 60 * 60 * 1000;
// 폰 여러 대: 폰의 저장 내용을 통째로 바꿔 끼운다
const tables = () => [db.coupons, db.images, db.settings];
const savePhone = async () => Promise.all(tables().map((t) => t.toArray()));
const loadPhone = async (rows) => { for (const [i, t] of tables().entries()) { await t.clear(); await t.bulkPut(rows[i]); } };
const later = (ms) => { remote.clock += ms; };
const lastFetch = () => remote.fetches.at(-1);
const point = async () => (await db.settings.get('syncPoint:u1')).value;
const expireFull = async () => { const p = (await db.settings.get('syncPoint:u1'))?.value; if (p) await db.settings.put({ key: 'syncPoint:u1', value: { ...p, fullAt: p.fullAt - TRUST_MS } }); };
const expireCheck = async () => { const p = await point(); await db.settings.put({ key: 'syncPoint:u1', value: { ...p, fullAt: p.fullAt - CHECK_EVERY_MS } }); };
const fullSync = async () => { await expireFull(); return syncNow('u1'); };

describe('바뀐 것만 읽기', () => {
  it('처음에는 전부, 그 뒤에는 바뀐 것만 읽는다(지운 기록도 다시 읽지 않는다)', async () => {
    for (const n of ['a', 'b', 'c', 'd']) await createCoupon({ fields: { productName: n } });
    const [x] = await db.coupons.toArray();
    await syncNow('u1'); await syncNow('u1');
    await purgeCoupon(x.id); await syncNow('u1'); await syncNow('u1');
    later(10 * OVERLAP_MS);
    const y = (await db.coupons.toArray()).find((c) => !c.purged);
    await updateCoupon(y.id, { memo: 'm' }); await syncNow('u1');
    await syncNow('u1'); // 방금 올린 것을 한 번 읽고 지점을 옮긴다
    await syncNow('u1');
    expect(remote.fetches[0].since).toBeNull();
    expect(lastFetch().since).not.toBeNull();
    expect(lastFetch().n).toBe(1); // 방금 올린 것만
    remote.putCalls = [];
    expect(await syncNow('u1')).toMatchObject({ pulled: 0, pushed: 0, failed: [] });
    expect(remote.putCalls).toEqual([]);
  });
  it('다른 폰의 새 쿠폰·수정·삭제를 바뀐 것만 읽어도 받는다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' } });
    const b = await createCoupon({ fields: { productName: 'b' } });
    await syncNow('u1');
    const phone1 = await savePhone();
    later(DAY / 2);
    await updateCoupon(a.id, { memo: '고침' }); await purgeCoupon(b.id);
    const c = await createCoupon({ fields: { productName: 'c' } });
    await syncNow('u1');
    await loadPhone(phone1);
    await syncNow('u1');
    expect(lastFetch()).toMatchObject({ n: 3 }); expect(lastFetch().since).not.toBeNull();
    expect((await db.coupons.get(a.id)).memo).toBe('고침');
    expect((await db.coupons.get(b.id)).purged).toBe(true);
    expect(await db.coupons.get(c.id)).toBeTruthy();
    expect((await db.coupons.get(a.id)).syncedAt).toBeUndefined();
  });
  it('폰 시계가 느린 폰이나 늦게 올린 변경도 서버가 받은 순서로 찾는다', async () => {
    await createCoupon({ fields: { productName: 'a' } }); await syncNow('u1');
    remote.coupons.push({ id: 'old-clock', status: 'active', productName: 'z', createdAt: 5, updatedAt: 5, syncedAt: ++remote.clock });
    expect((await syncNow('u1')).pulled).toBe(1);
  });
  it('서버 시각이 없는 옛 버전의 새 쿠폰은 30일 점검에서 개수가 달라 전부 읽고 받는다', async () => {
    await createCoupon({ fields: { productName: 'a' } }); await syncNow('u1'); await syncNow('u1');
    const old = (id) => ({ id, status: 'active', productName: id, createdAt: 5, updatedAt: 5 });
    remote.coupons.push(old('o1'));
    expect((await syncNow('u1')).pulled).toBe(0);
    expect((await fullSync()).pulled).toBe(1);
    remote.coupons.push(old('o2'));
    expect((await syncNow('u1')).pulled).toBe(0);
    await expireCheck();
    expect((await syncNow('u1')).pulled).toBe(1);
    expect(lastFetch().since).toBeNull();
  });
  it('폰 쿠폰이 비었으면 전부 다시 받는다', async () => {
    await createCoupon({ fields: { productName: 'a' } }); await syncNow('u1');
    await db.coupons.clear();
    expect((await syncNow('u1')).pulled).toBe(1);
  });
  it('저장하지 못한 것이 있으면 받은 지점을 옮기지 않아 다음에 다시 받는다', async () => {
    await createCoupon({ fields: { productName: 'a' } }); await syncNow('u1');
    const before = await point();
    later(10 * OVERLAP_MS);
    remote.coupons.push({ id: 'n1', status: 'active', createdAt: 5, updatedAt: 5, syncedAt: ++remote.clock });
    const spy = vi.spyOn(db.coupons, 'put').mockRejectedValueOnce(new Error('full'));
    expect((await syncNow('u1')).failed.length).toBe(1);
    spy.mockRestore();
    expect(await point()).toEqual(before);
    expect((await syncNow('u1')).pulled).toBe(1);
  });
  it('올리기에 실패한 변경은 다음 동기화에 올라간다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' } }); await syncNow('u1');
    await updateCoupon(a.id, { memo: 'm' });
    remote.putError = new Error('offline'); expect((await syncNow('u1')).failed.length).toBe(1);
    remote.putError = null; await syncNow('u1');
    expect(remote.coupons[0].memo).toBe('m');
  });
  it('서버를 읽는 사이 이 폰에서 고친 내용은 덮어쓰지 않는다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' } }); await syncNow('u1');
    remote.coupons = remote.coupons.map((c) => ({ ...c, memo: '다른 폰', updatedAt: c.updatedAt + 1, syncedAt: ++remote.clock }));
    const orig = db.coupons.toArray.bind(db.coupons);
    const spy = vi.spyOn(db.coupons, 'toArray').mockImplementationOnce(async () => { const rows = await orig(); await db.coupons.update(a.id, { memo: '이 폰', updatedAt: a.updatedAt + 9, dirty: 1 }); return rows; });
    await syncNow('u1'); spy.mockRestore(); await syncNow('u1');
    expect((await db.coupons.get(a.id)).memo).toBe('이 폰');
    expect(remote.coupons[0].memo).toBe('이 폰');
  });
  it('동기화 도중 폰을 비우면 옛 결과를 쓰지 않는다', async () => {
    await createCoupon({ fields: { productName: 'a' } }); await syncNow('u1');
    remote.coupons.push({ id: 'n1', status: 'active', createdAt: 5, updatedAt: 5, syncedAt: ++remote.clock });
    let wiped;
    remote.onFetch = () => { remote.onFetch = null; wiped = clearLocalData(); };
    await expect(syncNow('u1')).rejects.toMatchObject({ code: 'reset' });
    await wiped;
    expect(await db.coupons.count()).toBe(0);
    expect(await db.settings.get('syncPoint:u1')).toBeUndefined();
  });
});

describe('평소에는 백업만 하기', () => {
  const need = (now) => needsSync('u1', now);
  const backup = () => syncNow('u1', { uploadOnly: true });
  it('바꾼 쿠폰은 서버를 읽지 않고 올린다(등록, 수정, 삭제)', async () => {
    const a = await createCoupon({ fields: { productName: 'a' }, image: photo(1) }); await backup();
    expect(remote.fetches).toEqual([{ since: null, n: 0 }]); // 처음 한 번만 읽는다
    const before = await point();
    const b = await createCoupon({ fields: { productName: 'b' } }); await backup();
    await updateCoupon(a.id, { memo: 'm' }); await backup();
    await purgeCoupon(b.id); await backup();
    expect(remote.fetches.length).toBe(1);
    expect(await point()).toEqual(before);
    expect(remote.coupons.find((c) => c.id === a.id).memo).toBe('m');
    expect(remote.coupons.find((c) => c.id === b.id).purged).toBe(true);
    expect(await need()).toBe(false);
  });
  it('백업만 하던 폰을 비우면 전부 불러온다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' }, image: photo(1) }); await backup();
    const b = await createCoupon({ fields: { productName: 'b' }, image: photo(2) }); await backup(); await movePhotos('u1');
    await clearLocalData();
    expect(await need()).toBe(true);
    expect(await backup()).toMatchObject({ pulled: 2, pendingImages: 0, failed: [] });
    expect((await db.coupons.toArray()).map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
  });
  it('직접 동기화하면 다른 기기가 올린 것을 받는다', async () => {
    await createCoupon({ fields: { productName: 'a' } }); await backup();
    remote.coupons.push({ id: 'n1', status: 'active', createdAt: 5, updatedAt: 5, syncedAt: ++remote.clock });
    expect((await backup()).pulled).toBe(0);
    expect((await syncNow('u1')).pulled).toBe(1);
  });
  it('바뀐 것이 없으면 30일 동안 서버에 가지 않는다', async () => {
    expect(await need()).toBe(true);
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) }); await backup();
    const { fullAt } = await point();
    expect(await need(fullAt + CHECK_EVERY_MS - 1)).toBe(false);
    expect(await need(fullAt + CHECK_EVERY_MS)).toBe(true);
    expect(await need(fullAt - 1)).toBe(true); // 폰 시계를 뒤로 돌렸다
  });
  it('못 올린 변경이나 못 받은 사진이 있거나 다른 계정이면 동기화한다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' }, image: photo(1) }); await syncNow('u1');
    expect(await needsSync('u2')).toBe(true);
    await updateCoupon(a.id, { memo: 'm' }); expect(await need()).toBe(true);
    await syncNow('u1'); expect(await need()).toBe(false);
    await db.images.clear(); expect(await need()).toBe(true);
    await db.images.clear(); await db.coupons.clear(); expect(await need()).toBe(true);
  });
  it('서버를 못 읽었으면 다음에 열 때 다시 읽는다', async () => {
    await createCoupon({ fields: { productName: 'a' } });
    remote.onFetch = () => { throw new Error('offline'); };
    await syncNow('u1').catch(() => {});
    expect(await need()).toBe(true);
  });
});

describe('오래된 삭제 기록 정리', () => {
  it('점검 간격, 개수를 믿는 기간, 보관 기간 순으로 길다', () => { expect(CHECK_EVERY_MS).toBeLessThan(TRUST_MS); expect(TRUST_MS).toBeLessThan(KEEP_DAYS * DAY); });
  const sync = async () => { const r = await syncNow('u1'); await movePhotos('u1'); return r; };
  const tidy = async () => { const r = await fullSync(); return tidyServer('u1', r.verified, remote.clock); };
  // 쿠폰 a, b를 올리고 a를 지운 상태. asleep은 지우기 전에 꺼 둔 폰
  const setup = async () => {
    const a = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    const b = await createCoupon({ fields: { productName: 'b' }, image: photo(2) });
    await sync();
    const asleep = await savePhone();
    later(DAY); await purgeCoupon(a.id); await sync();
    return { a, b, asleep };
  };
  it('보관 기간까지는 두고, 지나면 기록과 남은 사진을 없앤다', async () => {
    const { a, b } = await setup();
    later(KEEP_DAYS * DAY - 1000);
    expect(await tidy()).toBe(0);
    expect(remote.coupons.length).toBe(2);
    remote.storage.set(`images:${a.imageId}`, blob()); // 못 지운 사진이 남아 있었다
    later(DAY);
    expect(await tidy()).toBe(1);
    expect(remote.coupons.map((c) => c.id)).toEqual([b.id]);
    expect([...remote.storage.keys()].sort()).toEqual([`images:${b.imageId}`, `thumbs:${b.imageId}`]);
    await expireFull(); await sync();
    expect((await db.coupons.toArray()).map((c) => c.id)).toEqual([b.id]); // 폰의 기록도 없어진다
    expect(remote.coupons.length).toBe(1);
  });
  it('1년 넘게 꺼 둔 폰을 켜도 지운 쿠폰이 되살아나지 않고, 남은 쿠폰은 그대로다', async () => {
    const { a, b, asleep } = await setup();
    later(400 * DAY); await tidy();
    await loadPhone(asleep); await expireFull();
    await sync();
    expect(remote.coupons.map((c) => c.id)).toEqual([b.id]);
    expect((await db.coupons.toArray()).map((c) => c.id)).toEqual([b.id]);
    expect(await db.images.get(a.imageId)).toBeUndefined();
    expect(await db.images.get(b.imageId)).toBeTruthy();
  });
  it('이 버전 전부터 꺼 둔 폰(받은 지점 없음)도 되살리지 않는다', async () => {
    const { b, asleep } = await setup();
    later(400 * DAY); await tidy();
    await loadPhone(asleep); await db.settings.clear(); await sync();
    expect(remote.coupons.map((c) => c.id)).toEqual([b.id]);
  });
  it('꺼 둔 폰에서 못 올린 새 쿠폰과 수정은 지우지 않고 사진까지 올린다', async () => {
    const { a, b, asleep } = await setup();
    later(400 * DAY); await tidy();
    await loadPhone(asleep);
    const n = await createCoupon({ fields: { productName: 'n' }, image: photo(3) });
    await updateCoupon(a.id, { memo: '꺼진 폰에서 고침' });
    await expireFull(); await sync();
    expect(remote.coupons.map((c) => c.id).sort()).toEqual([a.id, b.id, n.id].sort());
    expect(remote.storage.has(`images:${a.imageId}`) && remote.storage.has(`images:${n.imageId}`)).toBe(true);
  });
  it('서버를 못 읽으면 폰 쿠폰을 지우지 않는다', async () => {
    const { asleep } = await setup();
    later(400 * DAY); await tidy();
    await loadPhone(asleep); await expireFull();
    remote.onFetch = () => { throw Object.assign(new Error('x'), { code: 'unavailable' }); };
    await expect(syncNow('u1')).rejects.toMatchObject({ code: 'unavailable' });
    expect(await db.coupons.count()).toBe(2);
  });
  it('정리한 적이 없는데 서버에서 사라졌으면 지우지 않고 다시 올린다', async () => {
    const { b } = await setup();
    remote.coupons = []; remote.storage.clear();
    await expireFull(); await sync();
    expect(remote.coupons.map((c) => c.id)).toEqual([b.id]);
    expect(remote.storage.size).toBe(2);
  });
  it('사진을 지우지 못하거나 표시를 못 올리면 기록을 남겨 두고, 다음에 정리한다', async () => {
    await setup(); later(100 * DAY);
    remote.storageError = denied();
    await expect(tidy()).rejects.toBeTruthy();
    expect([remote.coupons.length, remote.mark]).toEqual([2, null]);
    remote.storageError = null; remote.markError = new Error('offline');
    await expect(tidy()).rejects.toBeTruthy();
    expect(remote.coupons.length).toBe(2);
    remote.markError = null;
    expect(await tidy()).toBe(1);
  });
  it('서버 시각이 없는 옛 삭제 기록은 시각을 찍고 그때부터 보관 기간을 센다', async () => {
    remote.coupons = [{ id: 'old', purged: true, status: 'trashed', imageRemoved: null, createdAt: 1, updatedAt: 1 }];
    expect(await tidy()).toBe(0);
    expect(remote.coupons[0].syncedAt).toBeGreaterThan(0);
    later(DAY); expect(await tidy()).toBe(0);
    later(KEEP_DAYS * DAY); expect(await tidy()).toBe(1);
    expect(remote.coupons).toEqual([]);
  });
  it('바뀐 것만 읽은 동기화 뒤에는 정리하지 않는다', async () => {
    await setup();
    expect((await syncNow('u1')).verified).toBeNull();
  });
  it('정리한 적이 있어도 서버 데이터를 지운 뒤 다시 로그인하면 폰 쿠폰을 모두 올린다', async () => {
    const { b } = await setup(); later(100 * DAY); await tidy();
    remote.coupons = []; remote.storage.clear(); remote.mark = null;
    await markAllUnsent(); await sync();
    expect(remote.coupons.map((c) => c.id)).toContain(b.id);
    expect(remote.storage.size).toBe(2);
  });
});

describe('30일 점검과 백업 묶음', () => {
  const backup = () => syncNow('u1', { uploadOnly: true });
  const settle = async () => { const r = await backup(); await movePhotos('u1'); if (r.verified) await tidyServer('u1', r.verified, remote.clock); return r; };
  const names = async () => (await db.coupons.toArray()).filter((c) => !c.purged).map((c) => c.productName).sort();
  const make = async (...n) => { for (const x of n) { await createCoupon({ fields: { productName: x } }); } };
  // 올린 시각을 띄워서, 겹쳐 읽는 범위(OVERLAP_MS)에 마지막 하나만 걸리게 한다
  const setup = async () => { remote.step = OVERLAP_MS + 1; await make('a', 'b', 'c', 'd'); await settle(); later(DAY); };
  const reads = () => remote.fetches.reduce((n, f) => n + f.n, 0);
  it('점검은 바뀐 것과 개수만 읽고, 맞으면 묶음을 새로 만든다', async () => {
    await setup(); expect(remote.bundlePuts).toBe(1);
    await expireCheck(); await settle(); // 처음에 올린 것을 한 번 읽는다
    later(DAY); await make('e'); await settle();
    remote.fetches = []; remote.counts = 0;
    later(DAY); await expireCheck(); await settle();
    expect(reads()).toBeLessThanOrEqual(2); // e와, 겹쳐 읽는 하나
    expect([remote.counts, remote.bundlePuts]).toEqual([1, 3]);
    expect(remote.fetches.every((f) => f.since !== null)).toBe(true);
    expect(await needsSync('u1')).toBe(false);
  });
  it('새 폰은 묶음 하나와 그 뒤에 바뀐 쿠폰만 읽고 모두 불러온다', async () => {
    await setup(); await expireCheck(); await settle(); later(DAY);
    const [x, y, z] = await db.coupons.toArray();
    await updateCoupon(x.id, { memo: '고침' }); await purgeCoupon(y.id); await make('e'); await settle();
    const want = await names();
    await clearLocalData(); remote.fetches = []; remote.bundleReads = 0;
    const r = await settle();
    expect([r.failed, r.pulled]).toEqual([[], 4]);
    expect(remote.bundleReads).toBe(1);
    expect(remote.fetches.length).toBe(1); expect(reads()).toBeLessThanOrEqual(4); // 바뀐 3개와, 겹쳐 읽는 하나
    expect(await names()).toEqual(want);
    expect((await db.coupons.get(x.id)).memo).toBe('고침');
    expect((await db.coupons.get(z.id)).dirty).toBe(0);
    expect(remote.coupons.length).toBe(5);
  });
  it.each([
    ['없으면', () => { remote.bundle = null; }],
    ['깨졌으면', () => { remote.bundle.data = remote.bundle.data.slice(0, 20); }],
    ['버전이 다르면', () => { remote.bundle.v = 99; }],
    ['담긴 수가 적힌 것과 다르면', () => { remote.bundle.count++; }],
    ['서버 개수와 맞지 않으면', () => { remote.coupons.push({ id: 'legacy', status: 'active', productName: 'z', createdAt: 1, updatedAt: 1 }); }],
  ])('묶음이 %s 전부 읽어서 불러온다', async (_n, spoil) => {
    await setup(); spoil();
    await clearLocalData(); await settle();
    expect(lastFetch().since).toBeNull();
    expect((await db.coupons.count())).toBe(remote.coupons.length);
    expect(await names()).toEqual(expect.arrayContaining(['a', 'b', 'c', 'd']));
  });
  it('v0.11에서 쓰던 폰은 처음 열 때 한 번 점검하고 묶음을 만든다', async () => {
    await setup(); remote.bundle = null;
    const { v, ...old } = await point(); await db.settings.put({ key: 'syncPoint:u1', value: old });
    expect(await needsSync('u1')).toBe(true);
    await settle();
    expect(remote.bundle.count).toBe(4); expect(await needsSync('u1')).toBe(false);
  });
  it('점검에서 서버에 빠진 쿠폰을 찾으면 다시 올린다', async () => {
    await setup(); remote.coupons.pop();
    await expireCheck(); await settle();
    expect(remote.coupons.length).toBe(4);
  });
  it('올리지 못한 변경이 있으면 점검한 것으로 치지 않는다', async () => {
    await setup(); await expireCheck(); const before = await point();
    await make('e'); remote.putError = new Error('offline');
    expect((await settle()).verified).toBeNull();
    expect((await point()).fullAt).toBe(before.fullAt);
  });
  it('점검만으로도 90일 지난 삭제 기록을 정리하고, 새 묶음에 지운 쿠폰이 없다', async () => {
    await setup(); const [x] = await db.coupons.toArray();
    await purgeCoupon(x.id); await settle();
    for (let i = 0; i < 4; i++) { later(30 * DAY); await expireCheck(); await settle(); }
    expect(remote.coupons.length).toBe(3); expect(remote.bundle.count).toBe(3);
    expect(await db.coupons.count()).toBe(3);
    expect(remote.fetches.filter((f) => f.since === null).length).toBe(1);
    await clearLocalData(); await settle();
    expect(await db.coupons.get(x.id)).toBeUndefined(); expect(await db.coupons.count()).toBe(3);
  });
  it('묶음을 새로 만들지 못하면 삭제 기록을 지우지 않는다(옛 묶음에서 되살아나지 않게)', async () => {
    await setup(); const [x] = await db.coupons.toArray();
    await purgeCoupon(x.id); await settle(); later(100 * DAY);
    await expireCheck(); await backup(); await expireCheck();
    const r = await backup(); remote.bundleError = new Error('offline');
    await expect(tidyServer('u1', r.verified, remote.clock)).rejects.toBeTruthy();
    expect(remote.coupons.length).toBe(4); expect(remote.mark).toBeNull();
  });
  it('오래 꺼 둔 폰도 묶음으로 맞추고 지운 쿠폰을 되살리지 않는다', async () => {
    await setup(); const asleep = await savePhone(); const [x] = await db.coupons.toArray();
    later(DAY); await purgeCoupon(x.id); await settle(); await expireCheck(); await settle();
    const active = await savePhone();
    await loadPhone(asleep); await expireFull(); await settle(); // 기록이 아직 묶음에 있을 때
    expect((await db.coupons.get(x.id)).purged).toBe(true);
    await loadPhone(active); later(100 * DAY); await expireCheck(); await settle(); expect(remote.coupons.length).toBe(3);
    await loadPhone(asleep); await expireFull(); await settle(); // 기록까지 정리된 뒤
    expect(await db.coupons.get(x.id)).toBeUndefined(); expect(remote.coupons.length).toBe(3);
  });
  it('묶음이 너무 크면 만들지 않고 옛 묶음도 지운다', async () => {
    await setup();
    const { saveBundle } = await import('../src/lib/bundle.js');
    const noise = Array.from({ length: 24 }, () => Buffer.from(crypto.getRandomValues(new Uint8Array(65536))).toString('base64')).join('');
    await saveBundle('u1', [{ id: 'x', memo: noise }], 1);
    expect(remote.bundle).toBeNull();
  });
});
