// 매시 정각에 돌면서, 알림 시각이 된 기기에 만료 임박·당일 쿠폰을 푸시로 알린다.
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { alertDates, localParts, messageFor } from './notify.js';

initializeApp();

// 지금 알림 받을 기기만 읽는다. 색인(firestore.indexes.json)이 아직 없으면 전부 읽어서 알림은 가게 한다.
async function devicesAt(db, hour) {
  const all = db.collectionGroup('devices');
  try {
    return (await all.where('kstHour', '==', hour).get()).docs;
  } catch (e) {
    if (e?.code !== 9) throw e; // 9 = FAILED_PRECONDITION(색인 없음)
    console.warn('devices index missing');
    return (await all.get()).docs;
  }
}

export const expiryPush = onSchedule({ schedule: '0 * * * *', timeZone: 'Asia/Seoul', region: 'asia-northeast3' }, async () => {
  const db = getFirestore();
  const now = new Date();
  const hour = localParts(now, 'Asia/Seoul').hour;
  const devices = await devicesAt(db, hour);
  const couponCache = new Map();
  for (const snap of devices) {
    const d = snap.data();
    if (!d.enabled || !d.token || d.kstHour !== hour) continue;
    const uid = snap.ref.parent.parent.id;
    const dates = alertDates(d, now);
    const key = `${uid} ${dates}`;
    if (!couponCache.has(key)) {
      const cs = await db.collection('users').doc(uid).collection('coupons').where('expiryDate', 'in', dates).get();
      couponCache.set(key, cs.docs.map((x) => x.data()));
    }
    const msg = messageFor(d, couponCache.get(key), now);
    if (!msg) continue;
    try {
      await getMessaging().send({ token: d.token, data: { title: msg.title, body: msg.body, couponId: msg.couponId } });
    } catch (e) {
      if (e?.code === 'messaging/registration-token-not-registered' || e?.code === 'messaging/invalid-registration-token') await snap.ref.delete();
      else console.error('push failed', uid, e?.code);
    }
  }
});
