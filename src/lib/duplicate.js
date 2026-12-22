// 같은 쿠폰인지 가린다. 바코드 번호가 먼저이고, 번호로 가릴 수 없을 때만 사진을 본다.
// 비교는 이 폰의 쿠폰으로만 한다(서버를 읽지 않는다). 서버에서 불러오는 쿠폰은 막지 않는다.
import { db } from './db.js';
import { sha256Hex } from './image.js';

// 비교할 번호. 띄어쓰기와 하이픈 차이는 없앤다. 숫자가 하나도 없으면('없음' 같은 글) 번호로 보지 않는다.
// QR에 든 주소는 하이픈까지 뜻이 있어서 띄어쓰기만 없앤다
export function codeKey(value) {
  const s = String(value ?? '').normalize('NFKC').replace(/\s+/g, '');
  if (!/\d/.test(s)) return '';
  const bare = s.replace(/[-\u2010-\u2015\u2212]/g, '');
  return /^[0-9A-Za-z]+$/.test(bare) ? bare : s;
}

// 같은 쿠폰이 있으면 { coupon, by: 'code' | 'photo' }, 없으면 null
// draft.samePhotoIds: 사진이 똑같은 쿠폰의 아이디(findSamePhoto)
// editing: 고치는 중인 저장된 쿠폰. 번호를 바꿨을 때만 본다(이미 겹쳐 있던 쿠폰도 메모 같은 다른 칸은 고칠 수 있게)
export function findSameCoupon(draft, coupons, editing = null) {
  const key = codeKey(draft.barcodeValue);
  if (editing && (!key || key === codeKey(editing.barcodeValue))) return null;
  // 휴지통에 있는 것보다 쓰고 있는 쿠폰을 먼저 알려 준다
  const others = coupons.filter((c) => !c.purged && c.id !== editing?.id)
    .sort((a, b) => (a.status === 'trashed') - (b.status === 'trashed'));
  const byCode = key && others.find((c) => codeKey(c.barcodeValue) === key);
  if (byCode) return { coupon: byCode, by: 'code' };
  if (editing) return null;
  // 양쪽 다 번호가 있고 서로 다르면 사진 한 장에 든 다른 쿠폰이다
  const ids = new Set(draft.samePhotoIds || []);
  const byPhoto = others.find((c) => ids.has(c.id) && !(key && codeKey(c.barcodeValue)));
  return byPhoto ? { coupon: byPhoto, by: 'photo' } : null;
}

// 사진이 똑같은 쿠폰의 아이디. 서버에서 불러온 사진에는 해시가 없어서, 크기가 같은 것만 그 자리에서 계산해 적어 둔다
export async function findSamePhoto(sha256, size) {
  const ids = (await db.images.where('sha256').equals(sha256).toArray()).map((i) => i.couponId);
  const unhashed = await db.images.filter((i) => !i.sha256 && i.sizeBytes === size).toArray();
  for (const i of unhashed) {
    try {
      const h = await sha256Hex(i.blob);
      await db.images.update(i.id, { sha256: h });
      if (h === sha256) ids.push(i.couponId);
    } catch (e) { console.warn('photo hash failed', e); } // iOS가 잃은 사진은 비교하지 못한다
  }
  return ids;
}
