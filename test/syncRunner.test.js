import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const remote = { hang: false, coupons: [], images: new Map(), failDownload: false, putCalls: [] };
vi.mock('../src/lib/firebase.js', () => ({
  fetchRemoteCoupons: async () => (remote.hang ? new Promise(() => {}) : remote.coupons.map((c) => ({ ...c }))),
  putRemoteCoupon: async (_u, c) => { remote.putCalls.push(c.id); remote.coupons = remote.coupons.filter((x) => x.id !== c.id).concat([c]); },
  uploadImage: async (_u, kind, id, blob) => { remote.images.set(`${kind}:${id}`, blob); },
  downloadImage: async (_u, kind, id) => {
    if (remote.failDownload) throw Object.assign(new Error('x'), { code: 'image-missing' });
    const b = remote.images.get(`${kind}:${id}`);
    if (!b) throw Object.assign(new Error('x'), { code: 'image-missing' });
    return b;
  },
  deleteImage: async (_u, kind, id) => { remote.images.delete(`${kind}:${id}`); },
}));

const { db } = await import('../src/lib/db.js');
const { createCoupon, purgeCoupon } = await import('../src/lib/coupons.js');
const { syncNow, setSyncTimeout } = await import('../src/lib/syncRunner.js');

const blob = (t = 'image/png') => new Blob([new Uint8Array(8)], { type: t });
const img = () => ({ blob: blob(), thumb: blob('image/jpeg'), mimeType: 'image/png', sizeBytes: 8, width: 1, height: 1, sha256: 'h' + Math.random() });

beforeEach(async () => {
  await db.coupons.clear(); await db.images.clear(); await db.settings.clear();
  remote.coupons = []; remote.images = new Map(); remote.failDownload = false; remote.putCalls = []; remote.hang = false; setSyncTimeout(55000);
});

describe('동기화 실행', () => {
  it('새 쿠폰은 서버로 올라가고 dirty가 풀린다(이미지 포함)', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    const r = await syncNow('u1');
    expect(r.failed).toEqual([]);
    expect(remote.coupons.map((x) => x.id)).toEqual([c.id]);
    expect(remote.images.has(`images:${c.imageId}`)).toBe(true);
    expect(remote.images.has(`thumbs:${c.imageId}`)).toBe(true);
    expect((await db.coupons.get(c.id)).dirty).toBe(0);
    expect((await db.images.get(c.imageId)).synced).toBe(2);
  });
  it('앱을 지운 뒤 새 기기: 쿠폰과 이미지를 받아온다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    await syncNow('u1');
    await db.coupons.clear(); await db.images.clear();
    const r = await syncNow('u1');
    expect(r.failed).toEqual([]);
    expect((await db.coupons.get(c.id)).productName).toBe('a');
    expect(await db.images.get(c.imageId)).toBeTruthy();
  });
  it('이미지를 못 받아도 쿠폰은 목록에 들어오고, 나중에 이미지가 생기면 채워진다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    await syncNow('u1');
    await db.coupons.clear(); await db.images.clear();
    remote.failDownload = true;
    const r1 = await syncNow('u1');
    expect(r1.failed).toEqual([]); // 이미지가 서버에 아직 없는 것은 오류가 아니라 대기
    expect(r1.pendingImages).toBe(1);
    expect((await db.coupons.get(c.id)).productName).toBe('a');
    expect(await db.images.get(c.imageId)).toBeUndefined();
    remote.failDownload = false;
    const r2 = await syncNow('u1');
    expect(r2.failed).toEqual([]);
    expect(await db.images.get(c.imageId)).toBeTruthy();
  });
  it('옛 방식(synced: 1)으로 올린 이미지는 다시 올린다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    await syncNow('u1');
    remote.images.clear();
    await db.images.update(c.imageId, { synced: 1 });
    await syncNow('u1');
    expect(remote.images.has(`images:${c.imageId}`)).toBe(true);
  });
  it('영구 삭제는 서버 이미지도 지우고 삭제 기록을 남긴다', async () => {
    const c = await createCoupon({ fields: { productName: 'a' }, image: img() });
    await syncNow('u1');
    await purgeCoupon(c.id);
    await syncNow('u1');
    expect(remote.images.size).toBe(0);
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
    await syncNow('u1');
    // 다른 기기가 서버의 썸네일과 번호를 바꿨다
    const newThumb = new Blob([new Uint8Array(3)], { type: 'image/jpeg' });
    remote.images.set(`thumbs:${c.imageId}`, newThumb);
    remote.coupons = remote.coupons.map((x) => (x.id === c.id ? { ...x, thumbRev: 1, updatedAt: x.updatedAt + 10 } : x));
    const r = await syncNow('u1');
    expect(r.failed).toEqual([]);
    const row = await db.images.get(c.imageId);
    expect(row.thumb.size).toBe(3);
    expect(row.thumbRev).toBe(1);
  });
});
