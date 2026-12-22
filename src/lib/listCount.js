// 홈 '전체 쿠폰' 제목 옆 개수. 거르는 중이면 전체와 걸러진 개수를 따로 보여 준다.
// 돌려주는 값은 [전체 개수, 걸러진 개수(없으면 '')]
export function listCount(total, shown, { filtered = false, searching = false } = {}) {
  const all = `${total}개`;
  if (!total || !(filtered || searching)) return [all, ''];
  return [all, `(${filtered ? '필터됨' : '검색됨'} ${shown}개)`];
}
