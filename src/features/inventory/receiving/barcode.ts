// Import only the formats printed on packaging and EquipQR labels. The general
// entry point pulls in unrelated formats and pushes the build over budget.
import BarcodeFormat from '@zxing/library/es2015/core/BarcodeFormat';
import BinaryBitmap from '@zxing/library/es2015/core/BinaryBitmap';
import ChecksumException from '@zxing/library/es2015/core/ChecksumException';
import DecodeHintType from '@zxing/library/es2015/core/DecodeHintType';
import FormatException from '@zxing/library/es2015/core/FormatException';
import NotFoundException from '@zxing/library/es2015/core/NotFoundException';
import RGBLuminanceSource from '@zxing/library/es2015/core/RGBLuminanceSource';
import HybridBinarizer from '@zxing/library/es2015/core/common/HybridBinarizer';
import Code128Reader from '@zxing/library/es2015/core/oned/Code128Reader';
import MultiFormatUPCEANReader from '@zxing/library/es2015/core/oned/MultiFormatUPCEANReader';
import QrScanner from 'qr-scanner';

import { CompactUpcReader } from './compactUpc';

export function createBarcodeReader() {
  const retail = new MultiFormatUPCEANReader(
    new Map([
      [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A]],
    ])
  );
  const readers = [retail, new Code128Reader(), new CompactUpcReader()];
  return (gray: Uint8ClampedArray, width: number, height: number) => {
    const frame = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray, width, height)));
    for (const reader of readers) {
      try {
        return reader.decode(frame).getText();
      } catch (error) {
        // A partially visible code can fail its format or checksum while the camera moves.
        if (
          error instanceof NotFoundException ||
          error instanceof FormatException ||
          error instanceof ChecksumException
        )
          continue;
        throw error;
      }
    }
    return '';
  };
}

// Use the same offline QR engine as Equipment Scanner. Only start it when
// a frame has no linear code, then reuse it until the camera is closed.
export function createLabelReader() {
  let engine: ReturnType<typeof QrScanner.createQrEngine> | undefined;
  const canvas = document.createElement('canvas');
  return {
    async read(frame: HTMLCanvasElement) {
      engine ??= QrScanner.createQrEngine();
      try {
        const result = await QrScanner.scanImage(frame, {
          qrEngine: engine,
          canvas,
          returnDetailedScanResult: true,
        });
        return result.data;
      } catch (error) {
        if (error === QrScanner.NO_QR_CODE_FOUND) return '';
        throw error;
      }
    },
    close() {
      void engine?.then(
        (decoder) => {
          if ('terminate' in decoder) decoder.terminate();
        },
        () => {
          /* read() reports initialization errors. */
        }
      );
    },
  };
}
