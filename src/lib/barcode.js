// 바코드 인식(zxing-wasm). iOS Safari에는 BarcodeDetector가 없어서 wasm으로 읽는다.
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';

let ready = null;

// wasm 파일 위치를 직접 지정한다(기본값은 외부 CDN이라 오프라인에서 안 됨).
export function initBarcode(wasmUrlOrBinary) {
  if (!ready) {
    const overrides =
      typeof wasmUrlOrBinary === 'string'
        ? { locateFile: (p, prefix) => (p.endsWith('.wasm') ? wasmUrlOrBinary : prefix + p) }
        : { wasmBinary: wasmUrlOrBinary };
    ready = prepareZXingModule({ overrides, fireImmediately: true });
  }
  return ready;
}

// ImageData 하나에서 바코드를 찾아 가장 그럴듯한 것 1개를 돌려준다.
// QR 같은 2차원 코드보다 1차원 막대 바코드를 먼저 고른다(기프티콘은 대부분 Code128/EAN).
export async function detectBarcode(imageData) {
  const results = await readBarcodes(imageData, { tryHarder: true, maxNumberOfSymbols: 4, formats: [] });
  if (!results.length) return null;
  const rank = (r) => (/QR|Matrix|Aztec|PDF417/i.test(r.format) ? 1 : 0);
  const best = [...results].sort((a, b) => rank(a) - rank(b))[0];
  const pts = [best.position.topLeft, best.position.topRight, best.position.bottomRight, best.position.bottomLeft];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    value: best.text,
    type: best.format,
    region: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y },
  };
}

// 번호를 4자리씩 끊어 읽기 쉽게 보여 준다
export function groupDigits(v) {
  if (!v) return '';
  return /^\d+$/.test(v) ? v.replace(/(\d{4})(?=\d)/g, '$1 ') : v;
}

// 크게 볼 때 막대를 화면에 맞춰 늘여도 되는지. 막대 바코드는 가로·세로 비율이 달라져도 똑같이 읽히지만
// QR 같은 2차원 코드나 원본 전체 보기는 비율을 지켜야 한다. 종류를 모르면 늘이지 않는다.
export function canStretchBarcode(c) {
  return !!c?.barcodeRegion && c.displayMode !== 'full' && !!c.barcodeType && !/QR|Matrix|Aztec|PDF417|Maxi/i.test(c.barcodeType);
}
