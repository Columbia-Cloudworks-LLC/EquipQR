import { expect, it } from 'vitest';
import { createBarcodeReader } from './barcode';

it('keeps scanning after a blank frame and decodes an EAN-13 without a network lookup', () => {
  // Guard bars, encoded digits and check digit of 4006381333931.
  const bits =
    '10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101';
  const width = bits.length * 4 + 160;
  const height = 144;
  const pixels = new Uint8ClampedArray(width * height).fill(255);
  const scan = createBarcodeReader();
  expect(scan(pixels, width, height)).toBe('');
  for (let y = 12; y < height - 12; y++) {
    [...bits].forEach((bit, i) => {
      const x = y * width + 80 + 4 * i;
      if (bit === '1') pixels.fill(0, x, x + 4);
    });
  }
  expect(scan(pixels, width, height)).toBe('4006381333931');
});
