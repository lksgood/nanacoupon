import { describe, it, expect } from 'vitest';
import { canStretchBarcode } from '../src/lib/barcode.js';

const region = { x: 0, y: 0, w: 100, h: 50 };
describe('크게 보기에서 막대를 늘여도 되는지', () => {
  it('막대 바코드는 늘인다', () => {
    for (const barcodeType of ['Code128', 'EAN13', 'EAN-13', 'ITF']) expect(canStretchBarcode({ barcodeType, barcodeRegion: region })).toBe(true);
  });
  it('2차원 코드, 원본 전체 보기, 종류나 영역을 모르는 경우는 비율을 지킨다', () => {
    for (const barcodeType of ['QRCode', 'DataMatrix', 'Aztec', 'PDF417', 'MaxiCode', '', undefined]) expect(canStretchBarcode({ barcodeType, barcodeRegion: region })).toBe(false);
    expect(canStretchBarcode({ barcodeType: 'Code128', barcodeRegion: region, displayMode: 'full' })).toBe(false);
    expect(canStretchBarcode({ barcodeType: 'Code128', barcodeRegion: null })).toBe(false);
    expect(canStretchBarcode(null)).toBe(false);
  });
});
