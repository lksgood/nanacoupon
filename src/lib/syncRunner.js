import { db, getSetting, setSetting, resetCount } from './db.js';
import { planSync, toRemote } from './sync.js';
import * as fb from './firebase.js';
import { fetchPhoto, queuePhotoDelete } from './photoStore.js';

let running = null;
export let SYNC_TIMEOUT_MS = 55000;
export const setSyncTimeout = (ms) => { SYNC_TIMEOUT_MS = ms; };

// 서버 읽기를 줄이려고 평소에는 바뀐 것만 읽고, 30일에 한 번만 전부 읽는다(오래된 삭제 기록 정리, 옛 버전이 올린 변경 맞추기).
// 삭제 기록 보관 기간(tombstones.js의 KEEP_DAYS)보다 짧아야, 오래 안 켠 폰이 켜자마자 전부 읽고 지워진 쿠폰을 알아챈다.
export const FULL_EVERY_MS = 30 * 24 * 60 * 60 * 1000;
// 서버 시각 순서와 저장되는 순서가 조금 어긋날 수 있어서, 지난번 지점보다 조금 앞부터 읽는다.
export const OVERLAP_MS = 10 * 1000;
// 올릴 것이 없으면 앱을 열거나 돌아와도 이 시간 안에는 서버를 읽지 않는다.
export const READ_EVERY_MS = 24 * 60 * 60 * 1000;
// { at: 이 서버 시각까지 받았음, readAt: 마지막으로 읽은 때, fullAt: 마지막으로 전부 읽은 때 }
const pointKey = (uid) => `syncPoint:${uid}`;

export async function pendingCount() {
  return db.coupons.where('dirty').equals(1).count();
}

// 앱 시작·화면 복귀·온라인 복귀 때 서버를 읽을 까닭이 있는지. 쿠폰은 이 폰에 다 있으므로 까닭이 없으면 읽지 않는다.
export async function needsSync(uid, now = Date.now()) {
  const point = await getSetting(pointKey(uid), null);
  if (!point || !(now >= point.readAt && now - point.readAt < READ_EVERY_MS)) return true;
  if (await pendingCount()) return true;
  const coupons = await db.coupons.toArray();
  if (!coupons.length) return true;
  const images = new Set(await db.images.toCollection().primaryKeys());
  return coupons.some((c) => !c.purged && c.imageId && !images.has(c.imageId)); // 아직 못 받은 사진
}

// 변경 직후, 직접 동기화를 눌렀을 때, 그리고 needsSync일 때 부른다. 동시에 두 번 돌지 않는다.
// full: 바뀐 것만이 아니라 서버의 쿠폰을 전부 읽는다(직접 '지금 동기화'를 눌렀을 때).
export function syncNow(uid, { full = false } = {}) {
  if (!uid) return Promise.resolve({ skipped: true });
  if (running) return running;
  // 서버 연결이 멈춰도 다음 동기화가 막히지 않게, 오래 걸리면 포기하고 비운다.
  let timer;
  const timeout = new Promise((_, rej) => {
    timer = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), SYNC_TIMEOUT_MS);
  });
  const p = Promise.race([doSync(uid, full), timeout]).finally(() => {
    clearTimeout(timer);
    if (running === p) running = null;
  });
  running = p;
  return p;
}

async function doSync(uid, wantFull) {
  const startedAt = Date.now();
  const resets = resetCount;
  const checkReset = () => { if (resets !== resetCount) throw Object.assign(new Error('reset'), { code: 'reset' }); };
  const point = await getSetting(pointKey(uid), null);
  const sinceFull = point ? startedAt - point.fullAt : null;
  const full = wantFull || !point || sinceFull >= FULL_EVERY_MS || sinceFull < 0 || (await db.coupons.count()) === 0;
  const remote = await fb.fetchRemoteCoupons(uid, full ? null : point.at - OVERLAP_MS);
  // 정리 표시는 쿠폰을 다 읽은 뒤에 읽는다. 정리하는 폰은 표시를 먼저 올리고 지우므로, 이 순서면 놓치지 않는다.
  const mark = full ? await fb.fetchTidyMark(uid) : null;
  const tidied = mark !== null && (point?.at || 0) - OVERLAP_MS <= mark;
  const local = await db.coupons.toArray();
  const { pull, push, drop } = planSync(local, remote, { full, tidied });
  let pulled = 0;
  let pushed = 0;
  const failed = [];

  for (const { syncedAt, ...r } of pull) {
    checkReset();
    try {
      if (r.purged && r.imageRemoved) await queuePhotoDelete(uid, r.imageRemoved); // 지운 폰이 Storage 사진까지 못 지웠을 수 있다
      await db.transaction('rw', db.coupons, db.images, async () => {
        const now = await db.coupons.get(r.id);
        if (now && now.updatedAt >= r.updatedAt) return; // 읽는 사이 이 폰에서 고쳤다. 다음 동기화에 올라간다
        if (r.purged && r.imageRemoved) await db.images.delete(r.imageRemoved);
        await db.coupons.put({ ...r, dirty: 0 });
      });
      if (!r.purged) pulled++; // 삭제 기록은 쿠폰이 아니라서 세지 않는다
    } catch (e) {
      failed.push({ id: r.id, error: String(e?.code || e) });
    }
  }

  // 다른 폰에서 지운 지 오래되어 삭제 기록까지 정리된 쿠폰
  for (const l of drop) {
    checkReset();
    await db.transaction('rw', db.coupons, db.images, async () => {
      const now = await db.coupons.get(l.id);
      if (!now || now.dirty || now.updatedAt !== l.updatedAt) return;
      if (now.imageId) await db.images.delete(now.imageId);
      await db.coupons.delete(l.id);
    });
  }

  // 받은 것을 모두 저장했을 때만 '여기까지 받았음'을 옮긴다
  if (!failed.length) {
    checkReset();
    const at = remote.reduce((m, r) => Math.max(m, r.syncedAt || 0), point?.at || 0);
    await setSetting(pointKey(uid), { at, readAt: startedAt, fullAt: full ? startedAt : point.fullAt });
  }

  // 이미지: 쿠폰만 있고 이미지가 없는 것을 받는다. 올리기는 동기화가 끝난 뒤 photoStore의 movePhotos가 한다.
  // 이미지 때문에 쿠폰 목록이 막히지 않게 쿠폰은 먼저 저장해 둔다.
  const { errors: imgErrors, pendingImages } = await syncImages(uid);
  failed.push(...imgErrors);

  const onServer = new Set(remote.map((r) => r.id));
  for (const l of push) {
    checkReset();
    try {
      if (!l.dirty) await db.coupons.update(l.id, { dirty: 1 }); // 못 올리면 다음 동기화가 이어서 올리게
      if (l.purged && l.imageRemoved) await queuePhotoDelete(uid, l.imageRemoved);
      // 서버에서 사라진 쿠폰을 다시 올릴 때는 사진도 없을 수 있어서 같이 새로 올린다
      if (full && !onServer.has(l.id) && l.imageId) await db.images.update(l.imageId, { sent: 0, stored: 0 });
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
  // 전부 읽었을 때만 서버의 삭제 기록 목록을 안다. 정리는 동기화가 끝난 뒤 tidyTombstones가 한다.
  const tombstones = full ? remote.filter((r) => r.purged) : [];
  return { pulled, pushed, failed, pendingImages, tombstones };
}

// 사진이 아직 Storage에 없거나 받을 수 없는 경우는 오류가 아니라 '대기'로 센다.
const PENDING_CODES = new Set(['image-missing']);

async function syncImages(uid) {
  const errors = [];
  let pendingImages = 0;
  const coupons = (await db.coupons.toArray()).filter((c) => !c.purged && c.imageId);
  for (const c of coupons) {
    try {
      const img = await db.images.get(c.imageId);
      if (img) {
        if ((c.thumbRev || 0) > (img.thumbRev || 0)) {
          // 다른 기기에서 상품 이미지를 다시 골랐다
          const thumb = await fetchPhoto(uid, 'thumbs', c.imageId, { rev: c.thumbRev, type: 'image/jpeg' });
          await db.images.update(img.id, { thumb, thumbRev: c.thumbRev, sent: 1, stored: 1 });
        }
      } else {
        const mime = c.imageMime || 'image/jpeg';
        const thumb = await fetchPhoto(uid, 'thumbs', c.imageId, { rev: c.thumbRev, type: 'image/jpeg' });
        const blob = await fetchPhoto(uid, 'images', c.imageId, { type: mime });
        await db.images.put({ id: c.imageId, couponId: c.id, blob, thumb, mimeType: mime, sizeBytes: blob.size, createdAt: c.createdAt, thumbRev: c.thumbRev || 0, sent: 1, stored: 1 });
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
