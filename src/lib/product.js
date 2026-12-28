// 쿠폰 캡처에서 상품 그림 찾기(순수 함수). 폰 안에서만 계산한다.
// 1. 캡처를 가로 240칸 안팎으로 줄이고, 색이 고르게 이어진 넓은 곳을 바탕으로 본다.
// 2. 바탕에 둘러싸인 덩어리와, 바탕 끝까지 꽉 찬 사진을 후보로 모은다. 바코드와 겹치는 것은 뺀다.
// 3. 크고, 색이 여러 가지이고, 선명할수록 점수가 높다. 글자는 두 색이 섞인 가는 줄이라 점수가 낮다.
// 좌표는 모두 입력 이미지 기준이다.
const GRID = 240;
const SAME_COLOR = 9; // 이웃한 칸의 색 차이가 이 이하면 이어진 바탕
const MIN_BASE = 0.012; // 바탕으로 볼 최소 넓이(전체 대비)
const MAX_PART = 0.45; // 이보다 넓으면 상품이 아니라 쿠폰 전체다
const MIN_CELLS = 8; // 가로세로가 이보다 작으면 버린다
// 이 점수가 넘어야 상품 그림으로 본다. 실제 쿠폰에서 상품은 1.0 이상, 글자와 로고는 0.25 이하였다
export const MIN_PRODUCT = 0.5;
// 목록처럼 작은 사진 칸(색이 고른 정사각형) 한가운데 있는 그림은 작아도 상품이다. 그만큼 점수를 더 준다
const IN_FRAME = 2;
const FRAME_CENTER = 0.15; // 칸 가운데에서 벗어나도 되는 정도(칸 크기 대비)

function shrink({ width: W, height: H, data }) {
  const k = Math.max(1, Math.min(W, H * 2) / GRID);
  const w = Math.max(1, Math.floor(W / k));
  const h = Math.max(1, Math.floor(H / k));
  const rgb = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)];
  const edge = (v, max) => Math.min(max, Math.floor(v * k));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const x0 = edge(x, W - 1); const x1 = Math.max(x0 + 1, edge(x + 1, W));
      const y0 = edge(y, H - 1); const y1 = Math.max(y0 + 1, edge(y + 1, H));
      let r = 0; let g = 0; let b = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) { const i = (yy * W + xx) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; }
      }
      const n = (x1 - x0) * (y1 - y0);
      const c = y * w + x;
      rgb[0][c] = r / n; rgb[1][c] = g / n; rgb[2][c] = b / n;
    }
  }
  return { k, w, h, rgb };
}

// 이어진 칸끼리 번호를 매긴다. inside(칸)이 참인 칸만, joined(칸, 이웃)이 참일 때 잇는다
function label(w, h, inside, joined = () => true) {
  const ids = new Int32Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  const groups = [];
  for (let s = 0; s < w * h; s++) {
    if (ids[s] >= 0 || !inside(s)) continue;
    const id = groups.length;
    let head = 0; let tail = 0;
    let x0 = w; let x1 = 0; let y0 = h; let y1 = 0;
    const visit = (from, to) => { if (ids[to] < 0 && inside(to) && joined(from, to)) { ids[to] = id; queue[tail++] = to; } };
    ids[s] = id; queue[tail++] = s;
    while (head < tail) {
      const c = queue[head++];
      const x = c % w; const y = (c / w) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (x > 0) visit(c, c - 1);
      if (x < w - 1) visit(c, c + 1);
      if (y > 0) visit(c, c - w);
      if (y < h - 1) visit(c, c + w);
    }
    groups.push({ id, n: tail, x0, x1, y0, y1 });
  }
  return { ids, groups };
}

// 상품일 수 있는 덩어리 목록 [{x, y, w, h, score}], 점수가 높은 순
export function findParts(img, barcode = null) {
  const { k, w, h, rgb: [R, G, B] } = shrink(img);
  const N = w * h;
  const flat = label(w, h, () => true, (a, b) => Math.abs(R[a] - R[b]) + Math.abs(G[a] - G[b]) + Math.abs(B[a] - B[b]) <= SAME_COLOR);
  const bases = flat.groups.filter((g) => g.n >= N * MIN_BASE);
  const bar = barcode && { x0: barcode.x / k - 1, x1: (barcode.x + barcode.w) / k + 1, y0: barcode.y / k - 1, y1: (barcode.y + barcode.h) / k + 1 };
  const parts = [];

  // 바탕이 사진 칸인지: 거의 정사각형이고, 네 변이 모두 그 바탕색이다
  const isFrame = (b) => {
    const bw = b.x1 - b.x0 + 1; const bh = b.y1 - b.y0 + 1;
    if (Math.abs(bw - bh) > Math.max(bw, bh) * 0.08 || bw > w * 0.6) return false;
    let on = 0;
    for (let x = b.x0; x <= b.x1; x++) on += (flat.ids[b.y0 * w + x] === b.id) + (flat.ids[b.y1 * w + x] === b.id);
    for (let y = b.y0; y <= b.y1; y++) on += (flat.ids[y * w + b.x0] === b.id) + (flat.ids[y * w + b.x1] === b.id);
    return on >= (bw + bh) * 2 * 0.85;
  };
  const centered = (b, x0, x1, y0, y1) => Math.abs(x0 + x1 - b.x0 - b.x1) / 2 <= (b.x1 - b.x0) * FRAME_CENTER
    && Math.abs(y0 + y1 - b.y0 - b.y1) / 2 <= (b.y1 - b.y0) * FRAME_CENTER;

  const add = (x0, x1, y0, y1, own, boost = 1) => {
    const bw = x1 - x0 + 1; const bh = y1 - y0 + 1;
    if (bw < MIN_CELLS || bh < MIN_CELLS || bw * bh > N * MAX_PART) return;
    if (bar && x0 < bar.x1 && x1 > bar.x0 && y0 < bar.y1 && y1 > bar.y0) return;
    const colors = new Map();
    let n = 0; let vivid = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        if (!own(i)) continue;
        n++;
        const key = ((R[i] >> 5) << 6) | ((G[i] >> 5) << 3) | (B[i] >> 5);
        colors.set(key, (colors.get(key) || 0) + 1);
        vivid += Math.max(R[i], G[i], B[i]) - Math.min(R[i], G[i], B[i]);
      }
    }
    if (!n) return;
    let variety = 0; // 색이 얼마나 여러 가지인지(엔트로피)
    for (const c of colors.values()) variety -= (c / n) * Math.log2(c / n);
    const score = Math.sqrt(n / N) * (0.3 + Math.min(1, vivid / n / 60)) * Math.max(0.2, variety) * Math.sqrt(n / (bw * bh)) * Math.min(1, bh / 16) * boost;
    parts.push({ x: x0 * k, y: y0 * k, w: bw * k, h: bh * k, score });
  };

  // 바탕에 둘러싸인 덩어리. 한 칸씩 부풀려서 조금 떨어진 글자나 그림 조각을 한 덩어리로 잇는다
  for (const base of bases) {
    const frame = isFrame(base);
    const near = new Uint8Array(N);
    for (let y = base.y0; y <= base.y1; y++) {
      for (let x = base.x0; x <= base.x1; x++) {
        if (flat.ids[y * w + x] === base.id) continue;
        for (let yy = Math.max(base.y0, y - 1); yy <= Math.min(base.y1, y + 1); yy++) {
          for (let xx = Math.max(base.x0, x - 1); xx <= Math.min(base.x1, x + 1); xx++) near[yy * w + xx] = 1;
        }
      }
    }
    const { ids, groups } = label(w, h, (i) => near[i] === 1);
    for (const g of groups) {
      if (g.x0 <= base.x0 || g.x1 >= base.x1 || g.y0 <= base.y0 || g.y1 >= base.y1) continue; // 바탕 밖으로 이어진 것
      add(g.x0 + 1, g.x1 - 1, g.y0 + 1, g.y1 - 1, (i) => ids[i] === g.id && flat.ids[i] !== base.id, frame && centered(base, g.x0, g.x1, g.y0, g.y1) ? IN_FRAME : 1);
    }
  }

  // 바탕 끝까지 꽉 찬 사진. 가장자리 한 칸을 깎아서 카드 테두리 같은 가는 선은 없앤다
  const isBase = new Uint8Array(flat.groups.length);
  bases.forEach((b) => { isBase[b.id] = 1; });
  const thick = new Uint8Array(N);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let all = 1;
      for (let yy = y - 1; yy <= y + 1 && all; yy++) for (let xx = x - 1; xx <= x + 1; xx++) if (isBase[flat.ids[yy * w + xx]]) all = 0;
      thick[y * w + x] = all;
    }
  }
  const photo = label(w, h, (i) => thick[i] === 1);
  for (const g of photo.groups) if (g.n > N * 0.01) add(g.x0 - 1, g.x1 + 1, g.y0 - 1, g.y1 + 1, () => true);

  return parts.sort((a, b) => b.score - a.score);
}

// 덩어리 전체가 들어가는 정사각형. 이미지 밖으로 나가지 않는다
export function squareAround(part, W, H) {
  const side = Math.min(W, H, Math.max(part.w, part.h) * 1.08);
  const at = (from, size, max) => Math.min(Math.max(0, from + size / 2 - side / 2), max - side);
  return { x: at(part.x, part.w, W), y: at(part.y, part.h, H), w: side, h: side };
}

// 누른 곳의 덩어리. 겹치면 점수가 높은 것, 살짝 빗나갔으면 slack 안에서 가장 가까운 것. 없으면 null
export function partAt(parts, px, py, slack = 0) {
  const gap = (p) => Math.hypot(Math.max(p.x - px, 0, px - p.x - p.w), Math.max(p.y - py, 0, py - p.y - p.h));
  let best = null; let bestGap = Infinity;
  for (const p of parts) { const d = gap(p); if (d <= slack && d < bestGap) { best = p; bestGap = d; } }
  return best;
}

// 자동으로 고른 칸. 상품 그림이 없는 쿠폰이면 found가 false이고, 바코드를 피한 가운데 칸을 돌려준다
export function suggestProductRegion(img, barcode = null) {
  const { width: W, height: H } = img;
  const best = findParts(img, barcode)[0];
  if (best && best.score >= MIN_PRODUCT) return { found: true, region: squareAround(best, W, H) };
  const above = barcode ? barcode.y : H;
  const below = barcode ? H - barcode.y - barcode.h : 0;
  const room = Math.max(1, above, below);
  const y0 = above >= below ? 0 : H - room;
  const side = Math.max(1, Math.min(W * 0.6, room));
  return { found: false, region: { x: (W - side) / 2, y: Math.min(H - side, y0 + (room - side) / 2), w: side, h: side } };
}
