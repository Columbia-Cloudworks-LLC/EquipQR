// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { inspectWorkbook } from '@vitest-harness/utils/workbook';
import { excelBlob } from './excelExport';

describe('Excel cell boundaries', () => {
  it('preserves literal labels, serial numbers, spaces and XML characters without formulas', async () => {
    const values = ['=label', '+label', '-label', '@label', '00042', '  工 & <truck> 🚜  ', 'line\nbreak'];
    const data = [values.map((_, i) => String(i)), values];
    const { rows, sheet } = await inspectWorkbook(await excelBlob([{ sheet: 'Labels', data }]));
    expect(rows('Labels')).toEqual(data);
    expect(sheet('Labels').querySelectorAll('c[t="s"]')).toHaveLength(2 * values.length);
  });

  it('preserves boolean and numeric cells, including zero', async () => {
    const data = [['Completed', 'Count', 'Hours'], [false, 0, 1.25]];
    const { sheet, rows } = await inspectWorkbook(await excelBlob([{ sheet: 'Report', data }]));
    expect(rows('Report')[1]).toEqual(['0', '0', '1.25']);
    expect(sheet('Report').querySelector('c[r="A2"]')?.getAttribute('t')).toBe('b');
  });

  it('rejects invalid numbers, structured cell options and missing worksheets', async () => {
    const object = JSON.parse('{"value":"label","type":"String"}');
    for (const cell of [object, Number.NaN, Infinity]) {
      await expect(excelBlob([{ sheet: 'Report', data: [[cell]] }])).rejects.toThrow('plain spreadsheet value');
    }
    await expect(excelBlob([])).rejects.toThrow('no worksheets');
  });
});
