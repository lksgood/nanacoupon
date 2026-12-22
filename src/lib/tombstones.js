// 완전히 지운 쿠폰의 삭제 기록 정리. 기록은 다른 폰이 삭제를 알 수 있을 만큼만 두고 서버에서 없앤다.
// 보관 기간보다 오래 안 켠 폰은 정리 표시(removedUpTo)를 보고 서버에 없는 쿠폰을 지운다(syncRunner.js).
import * as fb from './firebase.js';
import { flushDeletes, queuePhotoDelete } from './photoStore.js';

export const KEEP_DAYS = 90;
const KEEP_MS = KEEP_DAYS * 24 * 60 * 60 * 1000;

// tombstones: 방금 서버에서 전부 읽은 삭제 기록. 도중에 실패하면 오류를 내고, 다음에 전부 읽을 때 이어서 한다.
export async function tidyTombstones(uid, tombstones, now = Date.now()) {
  for (const t of tombstones.filter((x) => !x.syncedAt)) {
    // 그사이 다른 폰이 정리했으면 문서가 없다
    await fb.stampTombstone(uid, t.id).catch((e) => { if (e?.code !== 'not-found') throw e; });
  }
  const due = tombstones.filter((t) => t.syncedAt && now - t.syncedAt > KEEP_MS);
  if (!due.length) return 0;
  // 기록을 없애면 남은 사진을 찾을 길이 없다. Storage에 사진이 없는 것부터 확실히 한다.
  for (const t of due) await queuePhotoDelete(uid, t.imageRemoved);
  await flushDeletes(uid);
  // 표시가 먼저다. 기록만 없어지면 오래 안 켠 폰이 지운 쿠폰을 다시 올린다.
  await fb.raiseTidyMark(uid, Math.max(...due.map((t) => t.syncedAt)));
  for (const t of due) await fb.deleteTombstone(uid, t.id, t.syncedAt);
  return due.length;
}
