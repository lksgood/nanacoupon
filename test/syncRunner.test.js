import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const remote = { hang: false, coupons: [], images: new Map(), putCalls: [], storage: new Map(), storageError: null };
vi.mock('../src/lib/firebase.js', () => ({
  fetchRemoteCoupons: async () => (remote.hang ? new Promise(() => {}) : remote.coupons.map((c) => ({ ...c }))),
  putRemoteCoupon: async (_u, c) => { remote.putCalls.push(c.id); remote.coupons = remote.coupons.filter((x) => x.id !== c.id).concat([c]); },
  downloadImage: async (_u, kind, id) => {
    const b = remote.images.get(`${kind}:${id}`);
    if (!b) throw Object.assign(new Error('x'), { code: 'image-missing' });
    return b;
  },
  storageUpload: async (_u, kind, name, blob) => { if (remote.uploadError) throw remote.uploadError; remote.storage.set(`${kind}:${name}`, blob); },
  storageDownload: async (_u, kind, name) => {
    remote.reads = (remote.reads || 0) + 1;
    const b = remote.storage.get(`${kind}:${name}`);
    if (!b) throw Object.assign(new Error('x'), { code: 'storage/object-not-found' });
    if (remote.storageError) throw remote.storageError;
    return b;
  },
  storageDelete: async (_u, kind, name) => { if (remote.storageError) throw remote.storageError; remote.storage.delete(`${kind}:${name}`); },
  storageList: async (_u, kind) => { if (remote.storageError) throw remote.storageError; return [...remote.storage.keys()].filter((k) => k.startsWith(kind + ':')).map((k) => k.slice(kind.length + 1)); },
  deleteChunks: async (_u, id) => { if (remote.chunkError) throw remote.chunkError; remote.images.delete(`images:${id}`); remote.images.delete(`thumbs:${id}`); },
}));

const { db } = await import('../src/lib/db.js');
const { createCoupon, purgeCoupon } = await import('../src/lib/coupons.js');
const { clearLocalData, markPhotosUnsent } = await import('../src/lib/db.js');
const { movePhotos, photoCounts, storageProblem, forgetStorageProblem, problemText, storageName } = await import('../src/lib/photoStore.js');
const { syncNow, setSyncTimeout } = await import('../src/lib/syncRunner.js');

const blob = (t = 'image/png') => new Blob([new Uint8Array(8)], { type: t });
const img = () => ({ blob: blob(), thumb: blob('image/jpeg'), mimeType: 'image/png', sizeBytes: 8, width: 1, height: 1, sha256: 'h' + Math.random() });

beforeEach(async () => {
  await db.coupons.clear(); await db.images.clear(); await db.settings.clear();
  remote.coupons = []; remote.images = new Map(); remote.putCalls = []; remote.hang = false; remote.storage = new Map(); remote.storageError = null; remote.uploadError = null; remote.chunkError = null; remote.reads = 0; setSyncTimeout(55000);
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
    remote.images.set(`images:${c.imageId}`, blob()); // 옛 조각도 남아 있던 쿠폰
    await purgeCoupon(c.id);
    await syncNow('u1'); await movePhotos('u1');
    expect([remote.images.size, remote.storage.size]).toEqual([0, 0]);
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
    remote.coupons = remote.coupons.map((x) => (x.id === c.id ? { ...x, thumbRev: 1, updatedAt: x.updatedAt + 10 } : x));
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
// v0.8까지 쓰던 폰: 조각만 서버에 있는 상태를 만든다
const asOldVersion = async (c) => {
  const row = await db.images.get(c.imageId);
  remote.images.set(`images:${c.imageId}`, row.blob); remote.images.set(`thumbs:${c.imageId}`, row.thumb);
  await db.images.update(c.imageId, { synced: 2 });
};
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
  it('이미 조각으로 올려 둔 사진(이전 버전)도 옮긴다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await asOldVersion(c);
    expect((await photoCounts()).unsent).toBe(0);
    await movePhotos('u1');
    expect((await db.images.get(c.imageId)).stored).toBe(1);
    expect([remote.images.size, remote.storage.size]).toEqual([0, 2]); // 확인이 끝나서 옛 조각은 지웠다
  });
  it('Storage에서 받아서 확인되기 전에는 옛 조각을 지우지 않는다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await asOldVersion(c);
    remote.storageError = denied(); await movePhotos('u1');
    expect([remote.images.size, remote.storage.size]).toEqual([2, 2]);
    remote.storageError = null; await forgetStorageProblem();
    remote.storage.set(`thumbs:${c.imageId}`, new Blob([new Uint8Array(1)])); // 잘못 올라간 파일
    await movePhotos('u1');
    expect(remote.images.size).toBe(2);
  });
  it('옛 조각 지우기가 실패하면 다음에 다시 지운다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await asOldVersion(c);
    remote.chunkError = new Error('offline');
    await movePhotos('u1').catch(() => {});
    expect(remote.images.size).toBe(2);
    remote.chunkError = null; await movePhotos('u1');
    expect(remote.images.size).toBe(0);
  });
  it('앱을 지운 뒤: 조각이 없어도 Storage만으로 돌아오고 이미 옮긴 것으로 센다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(7) });
    await syncNow('u1'); await movePhotos('u1');
    await wipePhone();
    const r = await syncNow('u1');
    expect([r.failed, r.pendingImages]).toEqual([[], 0]);
    const row = await db.images.get(c.imageId);
    expect(new Uint8Array(await row.blob.arrayBuffer())[0]).toBe(7);
    expect(row.stored).toBe(1);
  });
  it('Storage가 막혀도(CORS 등) 앱을 지운 뒤 쿠폰이 돌아오고, 옛 사진은 조각으로 돌아온다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    const b = await createCoupon({ fields: { productName: 'b' }, image: photo(2) });
    await asOldVersion(a); await asOldVersion(b);
    await syncNow('u1'); remote.storageError = denied(); await movePhotos('u1'); await forgetStorageProblem();
    await wipePhone(); remote.reads = 0;
    const r = await syncNow('u1');
    expect([r.failed, r.pendingImages, r.pulled]).toEqual([[], 0, 2]);
    expect(await db.images.get(a.imageId)).toBeTruthy();
    expect((await db.images.get(b.imageId)).stored).toBe(0);
    expect(remote.reads).toBe(1); // 한 번 막히면 사진마다 기다리지 않는다
    expect((await storageProblem()).code).toBe('storage/retry-limit-exceeded');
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
  it('옛 버전 폰이 상품 그림을 조각에만 바꿔도, Storage의 옛 그림을 받지 않고 새 그림을 옮긴다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await movePhotos('u1');
    remote.images.set(`thumbs:${c.imageId}`, new Blob([new Uint8Array(3).fill(5)], { type: 'image/jpeg' }));
    remote.coupons = remote.coupons.map((x) => ({ ...x, thumbRev: 1, updatedAt: x.updatedAt + 10 }));
    await syncNow('u1');
    const row = await db.images.get(c.imageId);
    expect([row.thumb.size, row.stored]).toEqual([3, 0]);
    await movePhotos('u1');
    expect(remote.storage.get(`thumbs:${storageName('thumbs', c.imageId, 1)}`).size).toBe(3);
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
    await markPhotosUnsent();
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
    const p = movePhotos('u1');
    await new Promise((r) => { setTimeout(r, 0); });
    await createCoupon({ fields: { productName: 'b' }, image: photo(2) });
    movePhotos('u1');
    await p;
    expect((await photoCounts()).stored).toBe(2);
  });
  it('올리지 못한 사진은 이 폰에만 있는 것으로 센다(로그아웃 경고)', async () => {
    remote.uploadError = Object.assign(new Error('x'), { code: 'storage/unauthorized' });
    await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await movePhotos('u1');
    expect((await photoCounts()).unsent).toBe(1);
  });
  it('새 버전에서 다시 고른 상품 그림이 아직 안 올라왔으면, 옛 조각의 예전 그림을 새 그림으로 받지 않는다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: photo(1) });
    await syncNow('u1'); await asOldVersion(c);
    remote.coupons = remote.coupons.map((x) => ({ ...x, thumbRev: 1, thumbInStorage: true, updatedAt: x.updatedAt + 10 }));
    expect((await syncNow('u1')).pendingImages).toBe(1);
    expect((await db.images.get(c.imageId)).thumbRev || 0).toBe(0);
    remote.storage.set(`thumbs:${c.imageId}.r1`, new Blob([new Uint8Array(3)]));
    await syncNow('u1');
    expect((await db.images.get(c.imageId)).thumb.size).toBe(3);
  });
});
