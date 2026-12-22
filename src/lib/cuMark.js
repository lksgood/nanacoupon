// 교환처 칸의 'CU'를 글자 모양으로 알아본다. 순수 함수라 테스트로 확인한다.
// 글자 읽기 데이터가 한국어뿐이라 CU를 '[어리', '04', '604'처럼 매번 다르게 읽는다. 그래서 읽은 글자로는 알 수 없다.
// 틀리게 붙이는 것보다 못 찾는 것이 나아서, C와 U의 획이 모두 제자리에 있을 때만 맞다고 한다.

// 바탕과 다른 색으로 이어진 덩어리들
function blobs({ data, width, height }) {
  const lum = new Float32Array(width * height);
  for (let i = 0; i < lum.length; i++) lum[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
  const bg = lum.slice().sort()[lum.length >> 1]; // 칸의 절반 이상은 바탕이다
  let far = 0;
  for (const v of lum) far = Math.max(far, Math.abs(v - bg));
  if (far < 60) return [];
  const left = Uint8Array.from(lum, (v) => (Math.abs(v - bg) > far * 0.45 ? 1 : 0));
  const out = [];
  for (let start = 0; start < left.length; start++) {
    if (!left[start]) continue;
    const pixels = [start]; left[start] = 0;
    let x0 = width; let x1 = 0; let y0 = height; let y1 = 0;
    for (let n = 0; n < pixels.length; n++) {
      const x = pixels[n] % width; const y = (pixels[n] - x) / width;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx; const ny = y + dy; const at = ny * width + nx;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height && left[at]) { left[at] = 0; pixels.push(at); }
        }
      }
    }
    const w = x1 - x0 + 1; const h = y1 - y0 + 1;
    const on = new Set(pixels);
    // 덩어리 안의 네모(0~1 비율)에 획이 있는지
    const ink = (l, r, t, b) => {
      for (let y = Math.round(y0 + t * h); y < y0 + b * h; y++) for (let x = Math.round(x0 + l * w); x < x0 + r * w; x++) if (on.has(y * width + x)) return true;
      return false;
    };
    out.push({ x0, x1, y0, y1, w, h, ink });
  }
  return out;
}

const isC = ({ ink }) => ink(0, 0.3, 0.4, 0.6) && ink(0.35, 0.65, 0, 0.25) && ink(0.35, 0.65, 0.75, 1) && ink(0.65, 1, 0.08, 0.38) && ink(0.65, 1, 0.62, 0.92)
  && !ink(0.4, 1, 0.42, 0.6) && !ink(0.4, 0.6, 0.3, 0.7);
const isU = ({ ink }) => ink(0, 0.3, 0, 0.12) && ink(0.7, 1, 0, 0.12) && ink(0, 0.3, 0.4, 0.6) && ink(0.7, 1, 0.4, 0.6) && ink(0.35, 0.65, 0.78, 1)
  && !ink(0.35, 0.65, 0, 0.7);

export function isCuMark(image) {
  const all = blobs(image);
  const tall = Math.max(0, ...all.map((b) => b.h));
  const [c, u, more] = all.filter((b) => b.h > tall * 0.3).sort((a, b) => a.x0 - b.x0);
  if (!u || more || tall < 10) return false;
  const shape = (b) => b.w / b.h > 0.6 && b.w / b.h < 1.3;
  return Math.abs(c.h - u.h) < tall * 0.2 && u.x0 - c.x1 < tall * 0.6 && shape(c) && shape(u) && isC(c) && isU(u);
}

const LABEL = /교\s*환\s*처/;
// 글자 읽기 결과(blocks)에서 교환처 값이 있는 자리. 획이 잘리지 않게 둘레에 여백을 둔다
export function issuerLine(blocks) {
  const line = (blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).find((l) => LABEL.test(l.text));
  if (!line) return null;
  const at = line.words.findIndex((w) => /처/.test(w.text));
  const value = line.words.slice(at + 1).map((w) => w.bbox);
  if (at < 0 || !value.length) return null;
  const x0 = Math.min(...value.map((b) => b.x0)); const x1 = Math.max(...value.map((b) => b.x1));
  const y0 = Math.min(...value.map((b) => b.y0)); const y1 = Math.max(...value.map((b) => b.y1));
  const pad = Math.round((y1 - y0) / 2);
  return { left: Math.max(0, x0 - pad), top: Math.max(0, y0 - pad), width: x1 - x0 + pad * 2, height: y1 - y0 + pad * 2 };
}

export const markCu = (text) => text.replace(/(교\s*환\s*처)[^\n]*/, '교환처   CU');
