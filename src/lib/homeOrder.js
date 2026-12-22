// 홈의 세 영역(즐겨찾기, 만료 임박, 전체 쿠폰) 순서. 이 폰에만 저장한다.
export const HOME_SECTIONS = ['fav', 'exp', 'all'];

// 저장된 값에서 모르는 이름과 중복은 버리고, 빠진 영역은 기본 순서로 뒤에 붙인다.
// 저장된 순서가 없으면 예전 "만료 임박을 위에 두기" 설정을 이어받는다.
export function normalizeOrder(saved, expFirst = false) {
  if (!Array.isArray(saved)) return expFirst ? ['exp', 'fav', 'all'] : [...HOME_SECTIONS];
  const known = [...new Set(saved)].filter((k) => HOME_SECTIONS.includes(k));
  return [...known, ...HOME_SECTIONS.filter((k) => !known.includes(k))];
}

// 보이는 영역들 안에서 key를 to번째로 옮긴다. 숨긴 영역은 원래 자리를 지킨다.
export function moveSection(order, visible, key, to) {
  const seq = order.filter((k) => visible.includes(k));
  const from = seq.indexOf(key);
  if (from < 0) return [...order];
  seq.splice(from, 1);
  seq.splice(Math.min(seq.length, Math.max(0, to)), 0, key);
  let i = 0;
  return order.map((k) => (visible.includes(k) ? seq[i++] : k));
}
