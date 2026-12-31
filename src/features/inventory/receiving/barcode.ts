import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  NotFoundException,
  RGBLuminanceSource,
} from '@zxing/library';

export function createBarcodeReader() {
  const reader = new MultiFormatReader();
  reader.setHints(
    new Map([
      [
        DecodeHintType.POSSIBLE_FORMATS,
        [
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.CODE_128,
          BarcodeFormat.QR_CODE,
        ],
      ],
    ])
  );
  return (gray: Uint8ClampedArray, width: number, height: number) => {
    const frame = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray, width, height)));
    try {
      return reader.decodeWithState(frame).getText();
    } catch (error) {
      if (error instanceof NotFoundException) return '';
      throw error;
    }
  };
}
