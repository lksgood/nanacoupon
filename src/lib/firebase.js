import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } from 'firebase/auth';
import { getFirestore, collection, getDocs, doc, setDoc, limit, query } from 'firebase/firestore';
import { getStorage, ref, uploadBytes, getBytes, deleteObject } from 'firebase/storage';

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

let app, auth, fs, storage;
if (firebaseConfigured) {
  app = initializeApp(cfg);
  auth = getAuth(app);
  fs = getFirestore(app);
  storage = getStorage(app);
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
export async function uploadImage(uid, kind, id, blob) {
  await uploadBytes(ref(storage, `users/${uid}/${kind}/${id}`), blob, { contentType: blob.type || 'application/octet-stream' });
}
export async function downloadImage(uid, kind, id, type) {
  const bytes = await getBytes(ref(storage, `users/${uid}/${kind}/${id}`));
  return new Blob([bytes], { type: type || 'image/jpeg' });
}
export async function deleteImage(uid, kind, id) {
  try {
    await deleteObject(ref(storage, `users/${uid}/${kind}/${id}`));
  } catch (e) {
    if (e?.code !== 'storage/object-not-found') throw e;
  }
}
