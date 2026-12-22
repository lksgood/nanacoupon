// 서버와 맞춰 본 뒤의 뒷정리: 백업 묶음을 새로 만들고, 오래된 삭제 기록을 없앤다.
// 삭제 기록은 다른 폰이 삭제를 알 수 있을 만큼만 둔다. 보관 기간보다 오래 안 켠 폰은
// 정리 표시(removedUpTo)를 보고 서버에 없는 쿠폰을 지운다(syncRunner.js).
import { db } from './db.js';
import * as fb from './firebase.js';
import { flushDeletes, queuePhotoDelete } from './photoStore.js';
import { saveBundle } from './bundle.js';

export const KEEP_DAYS = 90;
const KEEP_MS = KEEP_DAYS * 24 * 60 * 60 * 1000;

// verified: syncNow가 서버와 맞춰 봤을 때 돌려준 값 { at, freshBundle, unstamped }
// 도중에 실패하면 오류를 내고, 다음 점검 때 이어서 한다.
export async function tidyServer(uid, { at, freshBundle, unstamped }, now = Date.now()) {
  for (const id of unstamped) {
    // 그사이 다른 폰이 정리했으면 문서가 없다
    await fb.stampTombstone(uid, id).catch((e) => { if (e?.code !== 'not-found') throw e; });
  }
  const rows = await db.coupons.toArray();
  if (rows.some((r) => r.dirty)) return 0; // 그사이 고친 쿠폰이 있으면 서버와 같지 않다
  const due = rows.filter((r) => r.purged && r.syncedAt && now - r.syncedAt > KEEP_MS);
  if (!due.length && freshBundle) return 0;
  // 기록을 없애면 남은 사진을 찾을 길이 없다. Storage에 사진이 없는 것부터 확실히 한다.
  for (const t of due) await queuePhotoDelete(uid, t.imageRemoved);
  if (due.length) await flushDeletes(uid);
  // 순서가 중요하다. 옛 묶음에는 지우기 전 쿠폰이 있을 수 있어서 묶음을 먼저 새로 만들고,
  // 오래 안 켠 폰이 지운 쿠폰을 다시 올리지 않게 표시를 올린 다음 기록을 지운다.
  const gone = new Set(due.map((t) => t.id));
  await saveBundle(uid, rows.filter((r) => !gone.has(r.id)), at);
  if (!due.length) return 0;
  await fb.raiseTidyMark(uid, Math.max(...due.map((t) => t.syncedAt)));
  for (const t of due) {
    await fb.deleteTombstone(uid, t.id, t.syncedAt);
    await db.transaction('rw', db.coupons, async () => {
      const cur = await db.coupons.get(t.id);
      if (cur?.purged && !cur.dirty && cur.syncedAt === t.syncedAt) await db.coupons.delete(t.id);
    });
  }
  return due.length;
}
