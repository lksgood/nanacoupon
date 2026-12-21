// 이 폰에 남은 쿠폰이 어느 계정 것인지 판단한다. 다른 계정의 쿠폰이 새 계정 서버로 올라가 섞이면 안 된다.
// ownerUid: 이 폰의 쿠폰 주인으로 기록해 둔 계정(없으면 null)
export function decideOwner({ ownerUid, uid, hasLocalCoupons }) {
  if (!ownerUid) return 'adopt'; // 처음이거나 이전 버전에서 쓰던 폰: 지금 계정을 주인으로 기록
  if (ownerUid === uid) return 'same';
  return hasLocalCoupons ? 'conflict' : 'adopt';
}
