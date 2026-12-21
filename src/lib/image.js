// 브라우저 전용 이미지 도구: 디코드, 해시, 상품 썸네일, 바코드 영역 자르기
export const MAX_BYTES = 20 * 1024 * 1024; // 20MB 이하는 원본 그대로
const MAX_DETECT_SIDE = 3000;

export async function sha256Hex(blob) {
  const buf = await blob.arrayBuffer();
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function decode(blob) {
  return createImageBitmap(blob);
}

function canvasFor(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function toBlob(canvas, type = 'image/jpeg', q = 0.85) {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('이미지 변환 실패'))), type, q));
}

// 인식용 ImageData. 너무 크면 긴 변 3000px로 줄이고, 줄인 비율(scale)도 돌려준다.
export function toImageData(bitmap) {
  const scale = Math.min(1, MAX_DETECT_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const c = canvasFor(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  return { imageData: ctx.getImageData(0, 0, w, h), scale };
}

// 상품 이미지 자동 추정(순수 함수): 바코드 위쪽 영역에서 "배경이 아닌 색이 꽉 찬" 가장 큰 정사각형을 고른다.
// 배경색은 영역에서 가장 흔한 색으로 보고, 그 색과 다른 픽셀의 비율(채움률)을 칸마다 센다.
// 채움률이 높고 칸이 클수록 점수가 높고, 같으면 가운데에 가까운 쪽을 고른다. 좌표는 입력 이미지 기준이다.
export function suggestProductRegion(img, barcode = null) {
  const { width: W, height: H, data } = img;
  // 바코드가 맨 위쪽(위 25% 안)에 있는 쿠폰은 바코드 아래쪽 영역에서 찾는다.
  const below = !!barcode && barcode.y < H * 0.25;
  const y0 = below ? Math.min(H - 1, Math.floor(barcode.y + barcode.h + 4)) : 0;
  const areaH = Math.max(1, below ? H - y0 : Math.min(H, barcode ? Math.floor(barcode.y - 6) : H));
  const side = Math.max(1, Math.min(W, areaH));
  const step = Math.max(1, Math.floor(side / 48));
  const gw = Math.ceil(W / step);
  const gh = Math.ceil(areaH / step);
  const px = (x, y) => ((y0 + Math.min(areaH - 1, y * step)) * W + Math.min(W - 1, x * step)) * 4;
  // 배경색: 32단계로 줄인 색 중 가장 많은 것
  const hist = new Map();
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = px(x, y);
      const key = ((data[i] >> 5) << 6) | ((data[i + 1] >> 5) << 3) | (data[i + 2] >> 5);
      hist.set(key, (hist.get(key) || 0) + 1);
    }
  }
  let bgKey = 0;
  let bgN = -1;
  for (const [k, n] of hist) if (n > bgN) { bgN = n; bgKey = k; }
  const br = ((bgKey >> 6) << 5) + 16;
  const bg = ((((bgKey >> 3) & 7) << 5) + 16);
  const bb = (((bgKey & 7) << 5) + 16);
  const S = new Float64Array((gw + 1) * (gh + 1));
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = px(x, y);
      const d = Math.abs(data[i] - br) + Math.abs(data[i + 1] - bg) + Math.abs(data[i + 2] - bb);
      const k = (y + 1) * (gw + 1) + (x + 1);
      S[k] = (d > 60 ? 1 : 0) + S[k - 1] + S[k - (gw + 1)] - S[k - (gw + 1) - 1];
    }
  }
  let best = { score: -1, x: 0, y: 0, sg: 1 };
  for (const f of [1, 0.85, 0.7, 0.55, 0.4]) {
    const sg = Math.max(1, Math.min(Math.round((side * f) / step), gw, gh));
    const n = sg * sg;
    const cx = (gw - sg) / 2;
    const cy = (gh - sg) / 2;
    const maxD = Math.hypot(cx, cy) || 1;
    for (let y = 0; y + sg <= gh; y++) {
      for (let x = 0; x + sg <= gw; x++) {
        const cover = (S[(y + sg) * (gw + 1) + x + sg] - S[y * (gw + 1) + x + sg] - S[(y + sg) * (gw + 1) + x] + S[y * (gw + 1) + x]) / n;
        const score = cover * cover * Math.pow((sg * step) / side, 0.6) * (1 - 0.1 * (Math.hypot(x - cx, y - cy) / maxD));
        if (score > best.score) best = { score, x, y, sg };
      }
    }
  }
  const out = Math.min(side, best.sg * step);
  const rx = Math.min(W - out, best.x * step);
  const ry = Math.min(Math.max(0, areaH - out), best.y * step);
  return { x: Math.max(0, rx), y: y0 + Math.max(0, ry), w: out, h: out };
}

// 정사각 영역을 잘라 192px 썸네일로 만든다.
export async function cropSquare(source, region, out = 192) {
  const bmp = source instanceof Blob ? await createImageBitmap(source) : source;
  const side = Math.max(1, Math.min(Math.round(region.w), bmp.width, bmp.height));
  const sx = Math.min(Math.max(0, Math.round(region.x)), bmp.width - side);
  const sy = Math.min(Math.max(0, Math.round(region.y)), bmp.height - side);
  const c = canvasFor(out, out);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(bmp, sx, sy, side, side, 0, 0, out, out);
  if (source instanceof Blob) bmp.close?.();
  return toBlob(c, 'image/jpeg', 0.85);
}

// 상세 화면용: 원본에서 바코드 영역만 잘라 흰 바탕 여백을 둔다(B 방식). 영역이 없으면 null.
export async function cropBarcode(blob, region) {
  if (!region) return null;
  const bmp = await createImageBitmap(blob);
  const padX = Math.round(region.w * 0.06);
  const padY = Math.round(Math.max(region.h * 0.03, 4)); // 아래 번호 글자가 섞이지 않게 위아래 여백은 작게
  const sx = Math.max(0, Math.round(region.x - padX));
  const sy = Math.max(0, Math.round(region.y - padY));
  const sw = Math.min(bmp.width - sx, Math.round(region.w + padX * 2));
  const sh = Math.min(bmp.height - sy, Math.round(region.h + padY * 2));
  const c = canvasFor(sw, sh);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);
  bmp.close?.();
  return toBlob(c, 'image/png');
}

// 20MB를 넘는 이미지 줄이기. 화질이 변하지 않는 방법(PNG 다시 저장)을 먼저 해 보고,
// 그래도 크면 긴 변 2560px, 품질 0.92로 줄인다. 줄인 뒤 바코드가 원본과 같은 값으로 읽히는지 확인한다.
// detect(imageData)는 {value}를 돌려주거나 null. 돌려주는 값: { blob, how: 'lossless'|'resized', verified }
export async function shrinkImage(file, detect, limit = MAX_BYTES, longSide = 2560) {
  const bmp = await createImageBitmap(file);
  try {
    const full = canvasFor(bmp.width, bmp.height);
    full.getContext('2d').drawImage(bmp, 0, 0);
    const png = await toBlob(full, 'image/png');
    if (png.size <= limit) return { blob: png, how: 'lossless', verified: true };

    const k = Math.min(1, longSide / Math.max(bmp.width, bmp.height));
    const c = canvasFor(Math.round(bmp.width * k), Math.round(bmp.height * k));
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const jpg = await toBlob(c, 'image/jpeg', 0.92);

    const before = await detect(toImageData(bmp).imageData);
    let verified = true;
    if (before) {
      const small = await createImageBitmap(jpg);
      const after = await detect(toImageData(small).imageData);
      small.close?.();
      verified = !!after && after.value === before.value;
    }
    return { blob: jpg, how: 'resized', verified };
  } finally {
    bmp.close?.();
  }
}
