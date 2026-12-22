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

// 사진의 한 부분을 원래 크기 그대로 픽셀로 꺼낸다
export async function cropPixels(blob, { left, top, width, height }) {
  const bmp = await decode(blob);
  const w = Math.min(width, bmp.width - left);
  const h = Math.min(height, bmp.height - top);
  const ctx = canvasFor(w, h).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, left, top, w, h, 0, 0, w, h);
  bmp.close?.();
  return ctx.getImageData(0, 0, w, h);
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
