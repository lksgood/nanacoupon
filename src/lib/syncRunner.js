import { db, getSetting, setSetting } from './db.js';
import { planSync, toRemote } from './sync.js';
import * as fb from './firebase.js';

let running = null;

export async function pendingCount() {
  return db.coupons.where('dirty').equals(1).count();
}

// 앱 시작·화면 복귀·변경 직후·온라인 복귀 때 부른다. 동시에 두 번 돌지 않는다.
export function syncNow(uid) {
  if (!uid) return Promise.resolve({ skipped: true });
  if (running) return running;
  running = doSync(uid).finally(() => {
    running = null;
  });
  return running;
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
        if (r.imageId && !(await db.images.get(r.imageId))) {
          const mime = r.imageMime || 'image/jpeg';
          const [thumb, blob] = await Promise.all([
            fb.downloadImage(uid, 'thumbs', r.imageId, 'image/jpeg'),
            fb.downloadImage(uid, 'images', r.imageId, mime),
          ]);
          await db.images.put({ id: r.imageId, couponId: r.id, blob, thumb, mimeType: mime, sizeBytes: blob.size, createdAt: r.createdAt, synced: 1 });
        }
        await db.coupons.put({ ...r, dirty: 0 });
      }
      pulled++;
    } catch (e) {
      failed.push({ id: r.id, error: String(e?.code || e) });
    }
  }

  for (const l of push) {
    try {
      if (l.purged) {
        if (l.imageRemoved) {
          await fb.deleteImage(uid, 'images', l.imageRemoved);
          await fb.deleteImage(uid, 'thumbs', l.imageRemoved);
        }
      } else if (l.imageId) {
        const img = await db.images.get(l.imageId);
        if (img && !img.synced) {
          await fb.uploadImage(uid, 'images', img.id, img.blob);
          await fb.uploadImage(uid, 'thumbs', img.id, img.thumb);
          await db.images.update(img.id, { synced: 1 });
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
  return { pulled, pushed, failed };
}

export async function lastSyncAt() {
  return getSetting('lastSyncAt', null);
}
