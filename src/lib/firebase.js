import { initializeApp } from 'firebase/app';
import { getAuth, deleteUser, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } from 'firebase/auth';
import { getMessaging, getToken, deleteToken, isSupported } from 'firebase/messaging';
import { getStorage, ref, uploadBytes, getBytes, deleteObject, listAll } from 'firebase/storage';
import { cleanRuleEdits } from './shopRules.js';
import { seoulHour } from './dates.js';
import { initializeFirestore, collection, getDocs, getDocsFromServer, getCountFromServer, getDocFromServer, doc, setDoc, updateDoc, deleteDoc, runTransaction, serverTimestamp, Timestamp, Bytes, where, limit, query, onSnapshot, documentId } from 'firebase/firestore';

const env = import.meta.env;
// 웹 앱 설정 값은 비밀이 아니라 화면에 그대로 들어가는 공개 값이에요(접근은 보안 규칙과 허용 목록이 막아요).
// Variables(VITE_FIREBASE_*)로 덮어쓸 수 있어요.
const cfg = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyBrq3c2fW_plR1LDpLuLAn1cZpGDaWr3Os',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'nanacoupon.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'nanacoupon',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'nanacoupon.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '719457982616',
  appId: env.VITE_FIREBASE_APP_ID || '1:719457982616:web:961dcc61a94cc5f5d198ed',
};

export const storageBucket = cfg.storageBucket;

// 설정 값(API 키 등)이 빠져 있으면 로그인 없이 이 기기에만 저장하는 모드로 동작한다.
export const firebaseConfigured = !!(cfg.apiKey && cfg.appId);

let app, auth, fs, storage;
if (firebaseConfigured) {
  app = initializeApp(cfg);
  auth = getAuth(app);
  // 사파리·일부 통신망에서 기본 연결이 멈추는 일이 있어서 자동으로 롱폴링으로 바꾸게 한다
  fs = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  // 버킷 CORS가 없으면 SDK가 2분씩 다시 시도하느라 동기화가 멈춘다. 짧게 끊는다
  storage = getStorage(app);
  storage.maxOperationRetryTime = 20000;
  storage.maxUploadRetryTime = 40000;
}

export function watchAuth(cb) {
  return onAuthStateChanged(auth, cb);
}

export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    return await signInWithPopup(auth, provider);
  } catch (e) {
    if (e?.code === 'auth/popup-blocked' || e?.code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw e;
  }
}
export const redirectResult = () => getRedirectResult(auth);
export const logout = () => signOut(auth);

// 연결이 끊기면 Firestore 요청은 오류 없이 계속 기다린다. 한 단계가 이만큼 멈추면 오류를 내고 다음 것은 지우지 않는다.
const STEP_MS = 60000;
function step(p) {
  let timer;
  const stuck = new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), STEP_MS); });
  return Promise.race([p, stuck]).finally(() => clearTimeout(timer));
}
// getDocs는 연결이 끊기면 빈 결과를 돌려줄 수 있다. '다 지웠음'으로 착각하지 않게 서버에서만 읽는다.
async function deleteCollection(col, size = 200) {
  for (;;) {
    const snap = await step(getDocsFromServer(query(col, limit(size))));
    if (snap.empty) return;
    await step(Promise.all(snap.docs.map((d) => deleteDoc(d.ref))));
  }
}
// '모두 지우기'를 한 시각(서버 시각, ms). 한 적이 없으면 null. 같은 계정을 쓰는 다른 폰이 이 값을 보고 스스로 비운다.
const erasedDoc = (uid) => doc(fs, 'erased', uid);
export async function fetchErasedAt(uid) {
  try {
    const snap = await getDocFromServer(erasedDoc(uid));
    return snap.exists() ? toMs(snap.data().at) : null;
  } catch (e) {
    if (e?.code === 'permission-denied') return null; // 새 규칙이 아직 배포되지 않았다
    throw e;
  }
}
// 모두 지우고 다른 폰에 알리는 표시를 남긴다. 끝까지 지우지 못하면 오류를 내고 표시도 남기지 않는다.
export async function eraseAccountData(uid) {
  await deleteAllUserData(uid);
  await step(setDoc(erasedDoc(uid), { at: serverTimestamp() }));
  // 지우는 사이 다른 폰이 올린 것을 한 번 더 치운다. 표시를 남겼으니 그 뒤로는 올리지 않는다
  try { await deleteAllUserData(uid); } catch (e) { console.warn('second erase', e); }
}
// 서버에 있는 내 쿠폰·사진을 모두 지운다. 끝까지 지우지 못하면 오류를 낸다.
async function deleteAllUserData(uid) {
  // 정리 표시가 남으면 다시 올려야 할 쿠폰을 '지워진 쿠폰'으로 볼 수 있어서 가장 먼저 지운다
  await step(deleteDoc(tidyDoc(uid)));
  await step(deleteBundle(uid));
  await deleteCollection(collection(fs, 'users', uid, 'coupons'));
  await deleteOldPhotos(uid);
  await deleteCollection(collection(fs, 'users', uid, 'devices'));
  for (const kind of ['images', 'thumbs']) {
    for (const name of await step(storageList(uid, kind))) {
      try { await step(storageDelete(uid, kind, name)); } catch (e) { if (e?.code !== 'storage/object-not-found') throw e; }
    }
  }
}
// 로그인 기록(계정)까지 지운다. 로그인한 지 오래되면 다시 로그인하라는 오류가 나서 false를 돌려준다.
export async function deleteAuthUser() {
  try { await deleteUser(auth.currentUser); return true; } catch { return false; }
}

// 허용 목록 확인: 규칙이 허용 목록 밖 계정을 거부하면 permission-denied가 난다.
export async function checkAllowed(uid) {
  try {
    await getDocs(query(collection(fs, 'users', uid, 'coupons'), limit(1)));
    return 'allowed';
  } catch (e) {
    if (e?.code === 'permission-denied') return 'denied';
    throw e;
  }
}

// 앱 관리자인지 규칙에 묻는다(firestore.rules의 isAdmin). 관리자가 아니면 읽기가 거부된다
export async function checkAdmin() {
  try {
    await getDocFromServer(doc(fs, 'admin', 'check'));
    return true;
  } catch (e) {
    if (e?.code === 'permission-denied') return false;
    throw e;
  }
}

// ---- 업데이트 노트에서 앱 관리자가 고친 것(noteEdits.js) ----
const noteEditsDoc = () => doc(fs, 'releaseNotes', 'edits');
export async function fetchNoteEdits() {
  return (await getDocFromServer(noteEditsDoc())).data()?.items ?? {};
}
// 한 버전만 바꾸고, 저장된 뒤의 전체를 돌려준다. 연결이 없으면 나중에 몰래 올라가지 않고 실패한다
export function saveNoteEdit(version, item) {
  return runTransaction(fs, async (tx) => {
    const items = { ...(await tx.get(noteEditsDoc())).data()?.items, [version]: item };
    tx.set(noteEditsDoc(), { items, updatedAt: serverTimestamp() });
    return items;
  });
}

// ---- 앱 관리자가 고친 분류 기준(shopRules.js) ----
const shopRulesDoc = () => doc(fs, 'shopRules', 'edits');
export async function fetchShopRules() {
  const d = (await getDocFromServer(shopRulesDoc())).data();
  return { items: d?.items ?? {}, updatedAt: d?.updatedAt?.toMillis() ?? 0 };
}
// 기준 하나만 바꾸고(item이 null이면 앱에 든 기본 기준으로), 저장된 뒤의 전체를 돌려준다. key가 null이면 전체를 item으로
export function saveShopRule(key, item) {
  return runTransaction(fs, async (tx) => {
    const saved = (await tx.get(shopRulesDoc())).data()?.items;
    const items = key === null ? { ...item } : { ...cleanRuleEdits(saved), [key]: item }; // 옛 모양으로 저장된 것은 이때 새 모양으로 바뀐다
    if (key !== null && !item) delete items[key];
    tx.set(shopRulesDoc(), { items, updatedAt: serverTimestamp() });
    return items;
  });
}

// ---- 앱 관리자: 사용량(usagePanel.js) ----
// 서버 함수가 적는 admin/{name} 문서를 보고 있는다. 화면을 연 동안만 쓴다. 문서가 없으면 null
export function watchAdminDoc(name, onData, onError) {
  return onSnapshot(doc(fs, 'admin', name), (snap) => {
    // 연결이 안 되면 '문서 없음'으로 온다. 아직 안 모은 것으로 잘못 알리지 않게 오류로 넘긴다
    if (!snap.exists() && snap.metadata.fromCache) onError(new Error('offline'));
    else onData(snap.exists() ? snap.data() : null);
  }, onError);
}
const usageDays = () => collection(fs, 'admin', 'usage', 'history');
export async function fetchUsageDay(day) {
  const snap = await step(getDocFromServer(doc(usageDays(), day)));
  return snap.exists() ? snap.data() : null;
}
// from~to(날짜, 문서 이름)의 지난 기록. 날짜 오름차순
export async function fetchUsageDays(from, to, includeEnd) {
  const snap = await step(getDocsFromServer(query(usageDays(), where(documentId(), '>=', from), where(documentId(), includeEnd ? '<=' : '<', to))));
  return snap.docs.map((d) => ({ ...d.data(), day: d.id })).sort((a, b) => (a.day < b.day ? -1 : 1));
}

// syncedAt: 서버가 마지막으로 받은 시각(서버 시계). '지난번 뒤에 바뀐 것'을 이 값으로 찾는다.
const couponDoc = (uid, id) => doc(fs, 'users', uid, 'coupons', id);
const tidyDoc = (uid) => doc(fs, 'users', uid, 'meta', 'tidy');
// 옛 버전이 올린 문서에는 없거나 시각이 아닌 값일 수 있다. 그때는 null
const toMs = (t) => (t instanceof Timestamp ? t.toMillis() : null);

// since(서버 시각, ms)를 주면 그 뒤에 바뀐 쿠폰만, 없으면 전부 읽는다.
// getDocs는 연결이 끊기면 빈 결과를 돌려줄 수 있다. '서버에 없음'으로 착각하지 않게 서버에서만 읽고, 못 읽으면 오류를 낸다.
export async function fetchRemoteCoupons(uid, since = null) {
  const col = collection(fs, 'users', uid, 'coupons');
  const snap = await getDocsFromServer(since === null ? col : query(col, where('syncedAt', '>', Timestamp.fromMillis(Math.max(0, since)))));
  return snap.docs.map((d) => { const c = d.data(); return { ...c, syncedAt: toMs(c.syncedAt) }; });
}
export function putRemoteCoupon(uid, c) {
  return setDoc(couponDoc(uid, c.id), { ...c, syncedAt: serverTimestamp() });
}

// 서버에 있는 쿠폰 문서 수(삭제 기록 포함). 1,000개까지 읽기 1건으로 센다
export async function countRemoteCoupons(uid) {
  return (await getCountFromServer(collection(fs, 'users', uid, 'coupons'))).data().count;
}

// ---- 백업 묶음(bundle.js) ----
const bundleDoc = (uid) => doc(fs, 'users', uid, 'meta', 'bundle');
export async function fetchBundle(uid) {
  const d = (await getDocFromServer(bundleDoc(uid))).data();
  return d ? { ...d, data: d.data instanceof Bytes ? d.data.toUint8Array() : null } : null;
}
export const putBundle = (uid, b) => setDoc(bundleDoc(uid), { ...b, data: Bytes.fromUint8Array(b.data) });
export const deleteBundle = (uid) => deleteDoc(bundleDoc(uid));

// ---- 오래된 삭제 기록 정리(tombstones.js) ----
// 정리 표시: 서버가 이 시각까지 받은 삭제 기록은 이미 없앴을 수 있다. 정리한 적이 없으면 null
export async function fetchTidyMark(uid) {
  const snap = await getDocFromServer(tidyDoc(uid));
  return snap.exists() ? toMs(snap.data().removedUpTo) : null;
}
export function raiseTidyMark(uid, ms) {
  return runTransaction(fs, async (tx) => {
    const snap = await tx.get(tidyDoc(uid));
    const cur = snap.exists() ? toMs(snap.data().removedUpTo) : null;
    if (cur === null || cur < ms) tx.set(tidyDoc(uid), { removedUpTo: Timestamp.fromMillis(ms) });
  });
}
// 서버 시각이 없는 옛 삭제 기록에 지금 시각을 찍는다(보관 기간은 이때부터 센다)
export const stampTombstone = (uid, id) => updateDoc(couponDoc(uid, id), { syncedAt: serverTimestamp() });
// 그사이 다른 폰이 되살렸거나 다시 올린 문서는 지우지 않는다
export function deleteTombstone(uid, id, syncedAt) {
  return runTransaction(fs, async (tx) => {
    const snap = await tx.get(couponDoc(uid, id));
    if (snap.exists() && snap.data().purged === true && toMs(snap.data().syncedAt) === syncedAt) tx.delete(couponDoc(uid, id));
  });
}

// ---- 사진: Storage ----
// 브라우저에서 getBytes로 받으려면 버킷 CORS에 앱 주소가 있어야 한다(docs/결정사항.md).
const photoRef = (uid, kind, name) => ref(storage, `users/${uid}/${kind}/${name}`);
export async function storageUpload(uid, kind, name, blob) {
  await uploadBytes(photoRef(uid, kind, name), blob, { contentType: blob.type || 'application/octet-stream' });
}
export async function storageDownload(uid, kind, name, type) {
  return new Blob([await getBytes(photoRef(uid, kind, name))], { type: type || 'image/jpeg' });
}
export const storageDelete = (uid, kind, name) => deleteObject(photoRef(uid, kind, name));
export async function storageList(uid, kind) {
  return (await listAll(ref(storage, `users/${uid}/${kind}`))).items.map((i) => i.name);
}

// v0.8까지 Firestore에 올린 사진 지우기(photoStore의 sweepOldPhotos가 확인을 마친 뒤 한 번 부른다)
export const deleteOldPhotos = (uid) => deleteCollection(collection(fs, 'users', uid, 'imgdata'), 20);

// ---- 만료 알림(웹 푸시) ----
// 푸시 인증 키(VAPID)는 Firebase 콘솔 > 프로젝트 설정 > 클라우드 메시징 > 웹 푸시 인증서에서 만든 공개 키예요.
const VAPID = env.VITE_FIREBASE_VAPID_KEY || '';
export const pushKeyReady = !!VAPID;

export async function pushSupported() {
  try { return !!VAPID && 'serviceWorker' in navigator && 'Notification' in window && (await isSupported()); } catch { return false; }
}
const deviceDoc = (uid, token) => doc(fs, 'users', uid, 'devices', token);

// 알림 권한을 받고 이 기기를 서버에 등록한다. 돌려주는 값: { token } 또는 { error }
export async function enablePush(uid, { hour, threshold }) {
  if (!(await pushSupported())) return { error: 'unsupported' };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { error: 'denied' };
  const reg = await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
  if (!token) return { error: 'no-token' };
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul';
  await setDoc(deviceDoc(uid, token), { token, enabled: true, hour, kstHour: seoulHour(hour), threshold, timeZone, updatedAt: Date.now() });
  return { token };
}
export function updatePush(uid, token, { hour, threshold }) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul';
  return setDoc(deviceDoc(uid, token), { token, enabled: true, hour, kstHour: seoulHour(hour), threshold, timeZone, updatedAt: Date.now() });
}
export async function disablePush(uid, token) {
  try { if (token) await deleteDoc(deviceDoc(uid, token)); } catch { /* 이미 없음 */ }
  try { await deleteToken(getMessaging(app)); } catch { /* 이미 없음 */ }
}
