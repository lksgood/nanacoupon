import { initializeApp } from 'firebase/app';
import { getAuth, deleteUser, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } from 'firebase/auth';
import { getMessaging, getToken, deleteToken, isSupported } from 'firebase/messaging';
import { initializeFirestore, collection, getDocs, doc, setDoc, deleteDoc, limit, query, where, Bytes } from 'firebase/firestore';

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

// 설정 값(API 키 등)이 빠져 있으면 로그인 없이 이 기기에만 저장하는 모드로 동작한다.
export const firebaseConfigured = !!(cfg.apiKey && cfg.appId);

let app, auth, fs;
if (firebaseConfigured) {
  app = initializeApp(cfg);
  auth = getAuth(app);
  // 사파리·일부 통신망에서 기본 연결이 멈추는 일이 있어서 자동으로 롱폴링으로 바꾸게 한다
  fs = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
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

// 서버에 있는 내 쿠폰·이미지 조각을 모두 지운다. 지운 개수를 돌려준다.
async function deleteCollection(col) {
  let n = 0;
  for (;;) {
    const snap = await getDocs(query(col, limit(200)));
    if (snap.empty) return n;
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    n += snap.size;
  }
}
export async function deleteAllUserData(uid) {
  const a = await deleteCollection(collection(fs, 'users', uid, 'coupons'));
  const b = await deleteCollection(collection(fs, 'users', uid, 'imgdata'));
  const c = await deleteCollection(collection(fs, 'users', uid, 'devices'));
  return a + b + c;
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

export async function fetchRemoteCoupons(uid) {
  const snap = await getDocs(collection(fs, 'users', uid, 'coupons'));
  return snap.docs.map((d) => d.data());
}
export function putRemoteCoupon(uid, c) {
  return setDoc(doc(fs, 'users', uid, 'coupons', c.id), c);
}
// 이미지는 Firestore에 조각(chunk)으로 저장한다. Storage 내려받기는 버킷 CORS 설정이 필요해서
// 브라우저에서 바로 쓸 수 없고, Firestore는 이미 로그인·허용 목록 규칙이 걸려 있다.
import { splitChunks, joinChunks, CHUNK_BYTES } from './chunks.js';

const chunkCol = (uid) => collection(fs, 'users', uid, 'imgdata');
const chunkId = (id, kind, i) => `${id}.${kind}.${i}`;

export async function uploadImage(uid, kind, id, blob) {
  const parts = splitChunks(new Uint8Array(await blob.arrayBuffer()), CHUNK_BYTES);
  for (let i = 0; i < parts.length; i++) {
    await setDoc(doc(chunkCol(uid), chunkId(id, kind, i)), {
      imageId: id, kind, i, n: parts.length, mime: blob.type || '', data: Bytes.fromUint8Array(parts[i]),
    });
  }
}
export async function downloadImage(uid, kind, id, type) {
  const snap = await getDocs(query(chunkCol(uid), where('imageId', '==', id)));
  const rows = snap.docs.map((d) => d.data()).filter((r) => r.kind === kind);
  if (!rows.length) throw Object.assign(new Error('image chunks missing'), { code: 'image-missing' });
  const bytes = joinChunks(rows.map((r) => ({ i: r.i, n: r.n, data: r.data.toUint8Array() })));
  return new Blob([bytes], { type: rows[0].mime || type || 'image/jpeg' });
}
export async function deleteImage(uid, kind, id) {
  const snap = await getDocs(query(chunkCol(uid), where('imageId', '==', id)));
  await Promise.all(snap.docs.filter((d) => d.data().kind === kind).map((d) => deleteDoc(d.ref)));
}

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
  await setDoc(deviceDoc(uid, token), { token, enabled: true, hour, threshold, timeZone, updatedAt: Date.now() });
  return { token };
}
export function updatePush(uid, token, { hour, threshold }) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul';
  return setDoc(deviceDoc(uid, token), { token, enabled: true, hour, threshold, timeZone, updatedAt: Date.now() });
}
export async function disablePush(uid, token) {
  try { if (token) await deleteDoc(deviceDoc(uid, token)); } catch { /* 이미 없음 */ }
  try { await deleteToken(getMessaging(app)); } catch { /* 이미 없음 */ }
}
