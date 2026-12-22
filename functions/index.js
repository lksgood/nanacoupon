// 매시 정각에 돌면서, 알림 시각이 된 기기에 만료 임박·당일 쿠폰을 푸시로 알린다.
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { localParts, messageFor } from './notify.js';

initializeApp();

export const expiryPush = onSchedule({ schedule: '0 * * * *', timeZone: 'Asia/Seoul', region: 'asia-northeast3' }, async () => {
  const db = getFirestore();
  const now = new Date();
  const devices = await db.collectionGroup('devices').get(); // 기기 수가 적어서 전체를 읽고 코드에서 거른다
  const couponCache = new Map();
  for (const snap of devices.docs) {
    const d = snap.data();
    if (!d.enabled || !d.token) continue;
    if (localParts(now, d.timeZone).hour !== d.hour) continue; // 알림 시각이 아니면 쿠폰을 읽지 않는다
    const uid = snap.ref.parent.parent.id;
    if (!couponCache.has(uid)) {
      const cs = await db.collection('users').doc(uid).collection('coupons').where('status', '==', 'active').get();
      couponCache.set(uid, cs.docs.map((x) => x.data()));
    }
    const msg = messageFor(d, couponCache.get(uid), now);
    if (!msg) continue;
    try {
      await getMessaging().send({ token: d.token, data: { title: msg.title, body: msg.body, couponId: msg.couponId } });
    } catch (e) {
      if (e?.code === 'messaging/registration-token-not-registered' || e?.code === 'messaging/invalid-registration-token') await snap.ref.delete();
      else console.error('push failed', uid, e?.code);
    }
  }
});
