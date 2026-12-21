import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import bwip from 'bwip-js';
import { initBarcode, detectBarcode, groupDigits } from '../src/lib/barcode.js';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

async function render(opts, pad = 40) {
  const png = await bwip.toBuffer({ scale: 3, ...opts });
  const { data, info } = await sharp(png).extend({ top: pad, bottom: pad, left: pad, right: pad, background: '#ffffff' }).flatten({ background: '#ffffff' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data), width: info.width, height: info.height, colorSpace: 'srgb' };
}

beforeAll(async () => {
  const wasm = fs.readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm'));
  await initBarcode(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
});

describe('바코드 인식(zxing-wasm)', () => {
  it('Code128 16자리 번호를 읽고 영역을 돌려준다', async () => {
    const img = await render({ bcid: 'code128', text: '4476056637490514', height: 14 });
    const r = await detectBarcode(img);
    expect(r.value).toBe('4476056637490514');
    expect(r.type).toBe('Code128');
    expect(r.region.w).toBeGreaterThan(50);
    expect(r.region.x).toBeGreaterThanOrEqual(0);
  });
  it('EAN-13도 읽는다', async () => {
    const r = await detectBarcode(await render({ bcid: 'ean13', text: '880947123456', height: 14 }));
    expect(r.value).toBe('8809471234561');
  });
  it('QR만 있으면 QR을 돌려준다', async () => {
    const r = await detectBarcode(await render({ bcid: 'qrcode', text: 'COUPON-1234' }));
    expect(r.value).toBe('COUPON-1234');
  });
  it('막대 바코드와 QR이 같이 있으면 막대를 먼저 고른다', async () => {
    const a = await render({ bcid: 'code128', text: '1234567890' }, 10);
    const b = await render({ bcid: 'qrcode', text: 'QR' }, 10);
    const w = a.width + b.width, h = Math.max(a.height, b.height);
    const data = new Uint8ClampedArray(w * h * 4).fill(255);
    const paste = (img, ox) => { for (let y = 0; y < img.height; y++) data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), (y * w + ox) * 4); };
    paste(a, 0); paste(b, a.width);
    const r = await detectBarcode({ data, width: w, height: h, colorSpace: 'srgb' });
    expect(r.value).toBe('1234567890');
  });
  it('바코드가 없는 흰 이미지는 null', async () => {
    const data = new Uint8ClampedArray(200 * 200 * 4).fill(255);
    expect(await detectBarcode({ data, width: 200, height: 200, colorSpace: 'srgb' })).toBeNull();
  });
  it('작은 이미지·1x1 같은 극단 입력에서도 던지지 않는다', async () => {
    const data = new Uint8ClampedArray(4).fill(255);
    expect(await detectBarcode({ data, width: 1, height: 1, colorSpace: 'srgb' })).toBeNull();
  });
});

describe('번호 보기 좋게', () => {
  it('숫자는 4자리씩, 그 밖은 그대로, 빈 값은 빈 문자열', () => {
    expect(groupDigits('4476056637490514')).toBe('4476 0566 3749 0514');
    expect(groupDigits('12345')).toBe('1234 5');
    expect(groupDigits('AB-12')).toBe('AB-12');
    expect(groupDigits('')).toBe('');
  });
});
