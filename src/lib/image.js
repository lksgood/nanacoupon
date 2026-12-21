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

// 상품 이미지 후보: 바코드 위쪽 영역에서 가운데 정사각형을 잘라 192px 썸네일로 만든다.
// (잘라 쓰는 방식은 아직 확정 전이라 시제품은 자동 추정만 한다)
export async function makeThumb(bitmap, barcodeRegion) {
  const topH = barcodeRegion ? Math.max(40, barcodeRegion.y - 8) : bitmap.height;
  const area = Math.min(bitmap.height, topH);
  const side = Math.min(bitmap.width, area);
  const sx = Math.round((bitmap.width - side) / 2);
  const sy = Math.round(Math.max(0, (area - side) / 2));
  const out = 192;
  const c = canvasFor(out, out);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, out, out);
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
