// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import QrScanner from 'qr-scanner';
import BitArray from '@zxing/library/es2015/core/common/BitArray';
import NotFoundException from '@zxing/library/es2015/core/NotFoundException';
import { CompactUpcReader } from './compactUpc';
import { createBarcodeReader, createLabelReader } from './barcode';

// Fixed bar patterns include the symbol guards and check digits. Keep leading
// zeros so a change in reader order cannot silently turn a UPC into an EAN.
it.each([
  [
    'EAN-13',
    '4006381333931',
    '10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101',
  ],
  [
    'UPC-A',
    '036000291452',
    '10100011010111101010111100011010001101000110101010110110011101001100110101110010011101101100101',
  ],
  ['UPC-E', '04252614', '101001110100100110111001001101101011110011001010101'],
  ['UPC-E with an invalid check digit', '', '101001110100100110110001001101100001010011001010101'],
  ['UPC-E case 1', '13434530', '101011110101000110111101001110101110010100001010101'],
  ['UPC-E case 2', '03456741', '101010000100111010110001000010101110110100011010101'],
  ['UPC-E case 3', '03456781', '101010000100111010110001000010101110110110111010101'],
  ['EAN-8', '96385074', '1010001011010111101111010110111010101001110111001010001001011100101'],
  ['Code 128', 'ABC', '11010010000101000110001000101100010001000110110011011001100011101011'],
])('checks %s after a blank frame offline', (_name, expected, bits) => {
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
  expect(scan(pixels, width, height)).toBe(expected);
});

it('rejects a truncated UPC-E row without a quiet zone', () => {
  const bits = '0000000000101001110100100110111001001101101011110011001010101';
  const row = new BitArray(bits.length);
  [...bits].forEach((bit, index) => {
    if (bit === '1') row.set(index);
  });
  expect(() => new CompactUpcReader().decodeRow(0, row)).toThrow(NotFoundException);
});

// The browser receiving spec also scans a generated lot QR through a video stream.
it('reuses the QR worker after blank frames and stops it when the camera closes', async () => {
  const terminate = vi.fn();
  vi.stubGlobal(
    'Worker',
    class {
      terminate = terminate;
    }
  );
  const worker = new Worker('test-qr-worker');
  const start = vi.spyOn(QrScanner, 'createQrEngine').mockResolvedValue(worker);
  const scan = vi.spyOn(QrScanner, 'scanImage').mockRejectedValue(QrScanner.NO_QR_CODE_FOUND);
  try {
    const labels = createLabelReader();
    expect(start).not.toHaveBeenCalled();
    const frame = document.createElement('canvas');
    expect(await labels.read(frame)).toBe('');
    expect(await labels.read(frame)).toBe('');
    expect(start).toHaveBeenCalledTimes(1);
    scan.mockRejectedValueOnce(new Error('Camera unavailable'));
    await expect(labels.read(frame)).rejects.toThrow('Camera unavailable');
    labels.close();
    await Promise.resolve();
    expect(terminate).toHaveBeenCalledOnce();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
