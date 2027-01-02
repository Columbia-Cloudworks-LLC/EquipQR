import { strFromU8, unzipSync } from 'fflate';
import { expect } from 'vitest';

// Inspect the actual Office XML in our own test downloads. A displayed value
// alone cannot tell us if a formula was written alongside it.
export async function inspectWorkbook(blob: Blob) {
  expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const parts = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  function xml(path: string) {
    const doc = new DOMParser().parseFromString(strFromU8(parts[path]), 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    return doc;
  }
  const strings = Array.from(xml('xl/sharedStrings.xml').querySelectorAll('si'), entry => entry.textContent);
  const sheetNames = Array.from(xml('xl/workbook.xml').querySelectorAll('sheet'), sheet => sheet.getAttribute('name'));
  const sheets = sheetNames.map((_, i) => {
    const sheet = xml(`xl/worksheets/sheet${i + 1}.xml`);
    expect(sheet.querySelector('f')).toBeNull();
    return sheet;
  });
  function sheet(name: string) {
    const doc = sheets[sheetNames.indexOf(name)];
    if (!doc) throw new Error(`Missing sheet ${name}`);
    return doc;
  }
  // These fixture sheets use columns A through Z. Explicit coordinates
  // preserve the positions of interior cells omitted for empty strings.
  function rows(name: string) {
    const records = Array.from(sheet(name).querySelectorAll('sheetData row'));
    const width = records[0].querySelectorAll('c').length;
    return records.map(row => {
      const values = Array<string>(width).fill('');
      for (const cell of row.querySelectorAll('c')) {
        const index = cell.getAttribute('r')!.charCodeAt(0) - 65;
        const value = cell.querySelector('v')!.textContent!;
        values[index] = cell.getAttribute('t') === 's' ? strings[Number(value)]! : value;
      }
      return values;
    });
  }
  return { sheetNames, sheet, rows };
}
