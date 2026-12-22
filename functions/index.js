// 매시 정각에 돌면서, 알림 시각이 된 기기에 만료 임박·당일 쿠폰을 푸시로 알린다.
// 그다음 앱 관리자 화면용 사용량(매시)과 청구 금액(하루 한 번)을 모은다. 알림이 실패해도 모으기는 한다.
// 예약은 이것 하나만 둔다(무료 예약 3개 한도).
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { alertDates, localParts, messageFor } from './notify.js';
import { collectUsage, metadataFetcher } from './usage-core.js';
import { collectBilling } from './billing-core.js';

initializeApp();

const gcp = metadataFetcher();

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

async function sendAlerts(db) {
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
}

// 사용량을 모으는 데 시간이 걸려서 제한 시간을 넉넉히 둔다. 알림이 두 번 가지 않게 실패해도 다시 돌리지 않는다
export const expiryPush = onSchedule({ schedule: '0 * * * *', timeZone: 'Asia/Seoul', region: 'asia-northeast3', timeoutSeconds: 540, retryCount: 0 }, async () => {
  const db = getFirestore();
  try {
    await sendAlerts(db);
  } finally {
    await collectUsage({ db, FieldValue, gcp }).catch((e) => console.error('사용량 모으기 실패', e));
    await collectBilling({ db, FieldValue, gcp }).catch((e) => console.error('청구 금액 모으기 실패', e));
  }
});
