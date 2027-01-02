import ChecksumException from '@zxing/library/es2015/core/ChecksumException';
import NotFoundException from '@zxing/library/es2015/core/NotFoundException';
import Result from '@zxing/library/es2015/core/Result';
import ResultPoint from '@zxing/library/es2015/core/ResultPoint';
import type BitArray from '@zxing/library/es2015/core/common/BitArray';
import UPCEReader from '@zxing/library/es2015/core/oned/UPCEReader';

// UPC-E suppresses zeros. Its final payload digit specifies which zeros to
// restore for the UPC-A check digit. Return the printed code to the operator.
function expandPayload(digits: string) {
  const last = digits[5];
  if (last <= '2') return digits.slice(0, 2) + last + '0000' + digits.slice(2, 5);
  if (last === '3') return digits.slice(0, 3) + '00000' + digits.slice(3, 5);
  if (last === '4') return digits.slice(0, 4) + '00000' + digits[4];
  return digits.slice(0, 5) + '0000' + last;
}

// ZXing 0.23.0 returns a number from UPCEReader.decodeMiddle where its
// shared row decoder expects an object. Reuse its sampling and guard checks.
export class CompactUpcReader extends UPCEReader {
  override decodeRow(y: number, row: BitArray) {
    const start = UPCEReader.findStartGuardPattern(row);
    let offset = start[1];
    const counters = new Int32Array(4);
    let digits = '';
    let parity = 0;
    for (let i = 0; i < 6; i++) {
      const pattern = UPCEReader.decodeDigit(row, counters, offset, UPCEReader.L_AND_G_PATTERNS);
      parity = (parity << 1) | Number(pattern >= 10);
      digits += String(pattern % 10);
      offset += counters[0] + counters[1] + counters[2] + counters[3];
    }
    const [stop, end] = this.decodeEnd(row, offset);
    const quiet = end + (end - stop);
    if (stop !== offset || quiet > row.getSize() || !row.isRange(end, quiet, false)) {
      throw new NotFoundException();
    }

    // Number system 1 uses the complement of the six parity bits for system 0.
    const system = parity & 32 ? 0 : 1;
    const check = UPCEReader.NUMSYS_AND_CHECK_DIGIT_PATTERNS[0].indexOf(system ? parity ^ 63 : parity);
    if (check < 0 || !UPCEReader.checkChecksum(system + expandPayload(digits) + check)) {
      throw new ChecksumException();
    }
    const points = [new ResultPoint(start[0], y), new ResultPoint(end, y)];
    return new Result(system + digits + check, new Uint8Array(), 0, points, this.getBarcodeFormat());
  }
}
