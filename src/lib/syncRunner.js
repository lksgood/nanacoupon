import { db, getSetting, setSetting } from './db.js';
import { planSync, toRemote } from './sync.js';
import * as fb from './firebase.js';

let running = null;
export let SYNC_TIMEOUT_MS = 55000;
export const setSyncTimeout = (ms) => { SYNC_TIMEOUT_MS = ms; };

export async function pendingCount() {
  return db.coupons.where('dirty').equals(1).count();
}

// 앱 시작·화면 복귀·변경 직후·온라인 복귀 때 부른다. 동시에 두 번 돌지 않는다.
export function syncNow(uid) {
  if (!uid) return Promise.resolve({ skipped: true });
  if (running) return running;
  // 서버 연결이 멈춰도 다음 동기화가 막히지 않게, 오래 걸리면 포기하고 비운다.
  let timer;
  const timeout = new Promise((_, rej) => {
    timer = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), SYNC_TIMEOUT_MS);
  });
  const p = Promise.race([doSync(uid), timeout]).finally(() => {
    clearTimeout(timer);
    if (running === p) running = null;
  });
  running = p;
  return p;
}

async function doSync(uid) {
  const remote = await fb.fetchRemoteCoupons(uid);
  const local = await db.coupons.toArray();
  const { pull, push } = planSync(local, remote);
  let pulled = 0;
  let pushed = 0;
  const failed = [];

  for (const r of pull) {
    try {
      if (r.purged) {
        if (r.imageRemoved) await db.images.delete(r.imageRemoved);
        await db.coupons.put({ ...r, dirty: 0 });
      } else {
        await db.coupons.put({ ...r, dirty: 0 });
      }
      pulled++;
    } catch (e) {
      failed.push({ id: r.id, error: String(e?.code || e) });
    }
  }

  // 이미지: 서버에 아직 없는 것(옛 방식 포함)은 올리고, 쿠폰만 있고 이미지가 없는 것은 받는다.
  // 이미지 때문에 쿠폰 목록이 막히지 않게 쿠폰은 먼저 저장해 둔다.
  const { errors: imgErrors, pendingImages } = await syncImages(uid);
  failed.push(...imgErrors);

  for (const l of push) {
    try {
      if (l.purged) {
        if (l.imageRemoved) {
          await fb.deleteImage(uid, 'images', l.imageRemoved);
          await fb.deleteImage(uid, 'thumbs', l.imageRemoved);
        }
      }
      await fb.putRemoteCoupon(uid, toRemote(l));
      // 올리는 사이 또 바뀌었으면 dirty를 유지한다
      const now = await db.coupons.get(l.id);
      if (now && now.updatedAt === l.updatedAt) await db.coupons.update(l.id, { dirty: 0 });
      pushed++;
    } catch (e) {
      failed.push({ id: l.id, error: String(e?.code || e) });
    }
  }

  await setSetting('lastSyncAt', Date.now());
  return { pulled, pushed, failed, pendingImages };
}

export const IMAGE_SYNC_VERSION = 2;

// 서버에 이미지 조각이 아직 없는 경우(다른 기기가 아직 못 올렸거나 옛 방식 쿠폰)는 오류가 아니라 "대기"로 센다.
const PENDING_CODES = new Set(['image-missing', 'image-incomplete']);

async function syncImages(uid) {
  const errors = [];
  let pendingImages = 0;
  const coupons = (await db.coupons.toArray()).filter((c) => !c.purged && c.imageId);
  for (const c of coupons) {
    try {
      const img = await db.images.get(c.imageId);
      if (img) {
        if (img.synced !== IMAGE_SYNC_VERSION) {
          await fb.uploadImage(uid, 'images', img.id, img.blob);
          await fb.uploadImage(uid, 'thumbs', img.id, img.thumb);
          await db.images.update(img.id, { synced: IMAGE_SYNC_VERSION });
        } else if ((c.thumbRev || 0) > (img.thumbRev || 0)) {
          // 다른 기기에서 상품 이미지를 다시 골랐다
          const thumb = await fb.downloadImage(uid, 'thumbs', c.imageId, 'image/jpeg');
          await db.images.update(img.id, { thumb, thumbRev: c.thumbRev });
        }
      } else {
        const mime = c.imageMime || 'image/jpeg';
        const thumb = await fb.downloadImage(uid, 'thumbs', c.imageId, 'image/jpeg');
        const blob = await fb.downloadImage(uid, 'images', c.imageId, mime);
        await db.images.put({ id: c.imageId, couponId: c.id, blob, thumb, mimeType: mime, sizeBytes: blob.size, createdAt: c.createdAt, synced: IMAGE_SYNC_VERSION, thumbRev: c.thumbRev || 0 });
      }
    } catch (e) {
      if (PENDING_CODES.has(e?.code)) pendingImages++;
      else errors.push({ id: c.id, error: String(e?.code || e?.message || e) });
    }
  }
  return { errors, pendingImages };
}

export async function lastSyncAt() {
  return getSetting('lastSyncAt', null);
}
