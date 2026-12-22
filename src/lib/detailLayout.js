// 쿠폰 상세에서 바코드를 놓는 자리. 쿠폰마다 금액·메모가 있기도 없기도 해서, 번호가 아니라 "어느 칸 바로 아래인지"로 이 폰에 저장한다.
export const DETAIL_BLOCKS = ['info', 'amount', 'memo', 'original', 'main', 'manage'];
export const DEFAULT_AFTER = 'info'; // 상품 이름 바로 아래
export const TOP = 'top'; // 맨 위(상품 이름 위)

export function normalizeAfter(saved) {
  return saved === TOP || DETAIL_BLOCKS.includes(saved) ? saved : DEFAULT_AFTER;
}

// 보이는 칸들(바코드 제외) 사이에서 바코드가 들어갈 번호. 기준 칸이 이 쿠폰에 없으면 그 위에서 가장 가까운 칸 아래로 간다.
export function barcodeIndex(visible, after) {
  if (after === TOP) return 0;
  const limit = DETAIL_BLOCKS.indexOf(normalizeAfter(after));
  return visible.filter((k) => DETAIL_BLOCKS.indexOf(k) <= limit).length;
}

// 바코드를 index번째에 놓았을 때 저장할 값
export function afterFor(visible, index) {
  const i = Math.min(visible.length, Math.max(0, index));
  return i === 0 ? TOP : visible[i - 1];
}

// 끄는 칸(from번째)을 dy만큼 옮겼을 때 들어갈 번호. boxes는 원래 자리의 {top, height} 목록이고 높이가 서로 달라도 된다.
// 내려갈 때는 아래쪽 끝이, 올라갈 때는 위쪽 끝이 다른 칸의 가운데를 넘으면 자리를 바꾼다.
export function dropIndex(boxes, from, dy) {
  const top = boxes[from].top + dy;
  const bottom = top + boxes[from].height;
  let to = from;
  boxes.forEach((b, i) => {
    const mid = b.top + b.height / 2;
    if (i > from && bottom > mid) to += 1;
    if (i < from && top < mid) to -= 1;
  });
  return to;
}
