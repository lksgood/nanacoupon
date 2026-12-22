// 쿠폰 사진은 Firebase Storage에만 올린다(Firestore에는 쿠폰 데이터만).
// v0.8까지 Firestore에 조각으로 올린 사진은 Storage로 복사하고, 확인이 끝날 때까지 받을 때만 대신 쓴다.
// images 표의 표시: sent 1 = Storage에 올림, stored 1 = 다시 받아서 원본과 같은 것까지 확인함,
// synced 2 = 조각이 서버에 있음(v0.8까지), cleared 1 = 확인을 마쳐서 서버의 조각을 지움
import { db, getSetting, setSetting } from './db.js';
import * as fb from './firebase.js';

export const HAS_CHUNKS = 2;

const THUMB_MS = 8000;
const IMAGE_MS = 20000;
const UPLOAD_MS = 40000;
const PASS_MS = 40000; // 한 번에 옮기는 시간. 남은 것은 다음 동기화 뒤에 잇는다
export const RETRY_AFTER_MS = 10 * 60 * 1000;

// 상품 이미지를 다시 고르면 이름이 바뀐다. 다른 폰이 옛 그림을 새 그림으로 잘못 받지 않게 한다.
export const storageName = (kind, id, rev) => (kind === 'thumbs' && rev ? `${id}.r${rev}` : id);
const idOfName = (name) => name.split('.r')[0];

const isMissing = (e) => e?.code === 'storage/object-not-found';
const codeOf = (e) => String(e?.code || e?.message || e);

function limitTime(p, ms) {
  let t;
  return Promise.race([p, new Promise((_, rej) => {
    t = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'storage/timeout' })), ms);
  })]).finally(() => clearTimeout(t));
}

// Storage가 막혀 있으면(권한, CORS, 연결) 동기화 때마다 기다리지 않게 잠시 쉰다.
export const storageProblem = () => getSetting('storageProblem', null);
export const forgetStorageProblem = () => setSetting('storageProblem', null); // 직접 동기화를 누르면 바로 다시 해 본다
const rememberProblem = (e, now = Date.now()) => setSetting('storageProblem', { code: codeOf(e), at: now });
async function resting(now = Date.now()) {
  const p = await storageProblem();
  return !!p && now - p.at < RETRY_AFTER_MS && now >= p.at;
}

// 사진 한 장 받기. chunks가 false면 옛 조각은 보지 않는다. 돌려주는 값: { blob, from: 'storage' | 'chunks' }
export async function fetchPhoto(uid, kind, id, { rev = 0, type, chunks = true } = {}) {
  if (!(await resting())) {
    try {
      const blob = await limitTime(fb.storageDownload(uid, kind, storageName(kind, id, rev), type), kind === 'thumbs' ? THUMB_MS : IMAGE_MS);
      return { blob, from: 'storage' };
    } catch (e) {
      if (!isMissing(e)) await rememberProblem(e);
    }
  }
  if (!chunks) throw Object.assign(new Error('not in storage yet'), { code: 'image-missing' });
  return { blob: await fb.downloadImage(uid, kind, id, type), from: 'chunks' };
}

async function sameBytes(a, b) {
  if (a.size !== b.size) return false;
  const [x, y] = [new Uint8Array(await a.arrayBuffer()), new Uint8Array(await b.arrayBuffer())];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

async function readable(blob) {
  try { return (await blob.arrayBuffer()).byteLength > 0; } catch { return false; }
}

// ---- 지울 사진 목록 ----
// Storage가 잠시 안 되어도 쿠폰 삭제는 바로 되게, 지울 사진은 적어 두었다가 처리한다.
const deleteKey = (uid) => `storageDeletes:${uid}`;
export async function queuePhotoDelete(uid, imageId) {
  if (!imageId) return;
  await db.transaction('rw', db.settings, async () => {
    const ids = await getSetting(deleteKey(uid), []);
    if (!ids.includes(imageId)) await setSetting(deleteKey(uid), [...ids, imageId]);
  });
}
async function flushDeletes(uid) {
  const ids = await getSetting(deleteKey(uid), []);
  if (!ids.length) return;
  const gone = new Set(ids);
  for (const kind of ['images', 'thumbs']) {
    const names = await limitTime(fb.storageList(uid, kind), IMAGE_MS);
    for (const name of names.filter((n) => gone.has(idOfName(n)))) {
      await limitTime(fb.storageDelete(uid, kind, name), IMAGE_MS).catch((e) => { if (!isMissing(e)) throw e; });
    }
  }
  await db.transaction('rw', db.settings, async () => {
    const now = await getSetting(deleteKey(uid), []);
    await setSetting(deleteKey(uid), now.filter((id) => !gone.has(id)));
  });
}

export async function photoCounts() {
  const rows = await db.images.toArray();
  return {
    total: rows.length,
    stored: rows.filter((r) => r.stored === 1).length,
    unsent: rows.filter((r) => r.sent !== 1 && r.stored !== 1 && r.synced !== HAS_CHUNKS).length, // 이 폰에만 있는 사진
  };
}

let running = null;
let stopping = false;
let again = null; // 도는 중에 또 부르면 끝난 뒤 한 번 더 돈다(그사이 등록한 사진)
// 동기화가 끝난 뒤 부른다. 쿠폰 동기화와 따로 돌아서 여기서 실패해도 쿠폰에는 영향이 없다.
export function movePhotos(uid) {
  if (!uid) return Promise.resolve();
  if (running) { again = uid; return running; }
  running = (async () => {
    for (let next = uid; next; next = stopping ? null : again) {
      again = null;
      await doMove(next);
    }
  })().finally(() => { running = null; });
  return running;
}

// 서버 데이터를 지우는 동안 새로 올리지 않게 멈춘다.
export async function stopMovingPhotos() {
  stopping = true;
  try { await running; } finally { stopping = false; }
}

async function doMove(uid) {
  const until = Date.now() + PASS_MS;
  const enough = () => stopping || Date.now() > until;
  try {
    await flushDeletes(uid);
    // 1) 올리기. 받기가 막혀 있어도(CORS) 올리기는 되므로 새 사진부터 서버에 둔다
    for (const id of await db.images.toCollection().primaryKeys()) {
      if (enough()) return;
      const img = await db.images.get(id);
      if (!img || img.sent === 1 || img.stored === 1) continue;
      if (!(await readable(img.blob)) || !(await readable(img.thumb))) continue; // iOS가 저장소 파일을 잃은 경우. 상세를 열면 다시 받는다
      await limitTime(fb.storageUpload(uid, 'images', id, img.blob), UPLOAD_MS);
      await limitTime(fb.storageUpload(uid, 'thumbs', storageName('thumbs', id, img.thumbRev), img.thumb), UPLOAD_MS);
      await markIfSame(img, { sent: 1 });
    }
    // 2) 받아서 원본과 같은지 확인하기
    if (await resting()) return;
    for (const id of await db.images.toCollection().primaryKeys()) {
      if (enough()) return;
      const img = await db.images.get(id);
      if (!img || img.sent !== 1 || img.stored === 1) continue;
      // 작은 그림부터 받아서, 막혀 있으면 빨리 안다
      const thumb = await limitTime(fb.storageDownload(uid, 'thumbs', storageName('thumbs', id, img.thumbRev)), THUMB_MS);
      const image = await limitTime(fb.storageDownload(uid, 'images', id), IMAGE_MS);
      if (!(await sameBytes(image, img.blob)) || !(await sameBytes(thumb, img.thumb))) {
        await markIfSame(img, { sent: 0 }); // 다음에 다시 올린다
        throw Object.assign(new Error('mismatch'), { code: 'storage/mismatch' });
      }
      await markIfSame(img, { stored: 1 });
    }
    await forgetStorageProblem();
  } catch (e) {
    await rememberProblem(e);
    return;
  }
  // 3) 확인까지 끝난 사진만 Firestore의 옛 조각을 지운다. 실패하면 다음에 다시 한다
  for (const id of await db.images.toCollection().primaryKeys()) {
    if (enough()) return;
    const img = await db.images.get(id);
    if (!img || img.stored !== 1 || img.cleared === 1) continue;
    await fb.deleteChunks(uid, id);
    await markIfSame(img, { cleared: 1, synced: 0 });
  }
}
// 그사이 상품 그림을 다시 골랐거나 지운 사진에는 표시하지 않는다
async function markIfSame(img, patch) {
  await db.transaction('rw', db.images, async () => {
    const now = await db.images.get(img.id);
    if (now && (now.thumbRev || 0) === (img.thumbRev || 0)) await db.images.update(img.id, patch);
  });
}

// 설정 화면에 보여 줄 까닭
export function problemText(code) {
  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') return '저장소 권한이 막혀 있어요';
  if (code === 'storage/quota-exceeded') return '저장소 용량이 찼어요';
  if (code === 'storage/mismatch') return '올린 사진이 원본과 달라요';
  return '저장소에서 사진을 받지 못했어요';
}
