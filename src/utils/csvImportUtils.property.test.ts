import * as fc from 'fast-check';
import Papa from 'papaparse';
import { describe, expect, it } from 'vitest';
import { arrayToCsv, sanitizeSpreadsheetCell } from '@/utils/exportUtils';
import { autoMapHeaders, errorReportCsv, normalizeHeader, stripBOM, toSnakeCase } from '@/utils/csvImportUtils';
import { excelBlob } from '@/utils/excelExport';
import { inspectWorkbook } from '@vitest-harness/utils/workbook';
import { buildCsvTable, escapeCSVValue } from '../../supabase/functions/_shared/csv-export';
import { check } from '@vitest-harness/properties/check';

// Use inert labels, including quoted fields, Unicode, embedded delimiters and newlines.
const marker = fc.constantFrom('=', '+', '-', '@');
const whitespace = fc.constantFrom('', ' ', '  ', '\t', '\r\n', '\u00a0');
const text = fc.array(fc.constantFrom('A', '0', 'ø', '工', '🚜', '"', ',', ' ', '\n', '\r', '\r\n'), {
  maxLength: 20,
}).map(parts => parts.join(''));
const prefixed = fc.tuple(whitespace, marker, text).map(([space, lead, tail]) => space + lead + 'label' + tail);
const cell = fc.oneof(text, prefixed);
const row = fc.tuple(cell, cell, cell);

function readRows(csv: string) {
  const result = Papa.parse<string[]>(csv, { delimiter: ',', newline: '\n', dynamicTyping: false });
  expect(result.errors).toEqual([]);
  return result.data;
}

describe('CSV import and export', () => {
  it('neutralizes each formula marker once in both spreadsheet serializers', () =>
    check(prefixed, value => {
      const expected = "'" + value;
      expect(sanitizeSpreadsheetCell(value)).toBe(expected);
      expect(sanitizeSpreadsheetCell(expected)).toBe(expected);
      expect(readRows('ref,' + escapeCSVValue(value))).toEqual([['ref', expected]]);
    }));

  it('round trips header and row boundaries through an independent CSV reader', () =>
    check(fc.array(row, { minLength: 2, maxLength: 7 }), rows => {
      const expected = rows.map(values => values.map(value =>
        ['=', '+', '-', '@'].includes(value.trimStart().charAt(0)) ? "'" + value : value,
      ));
      const browser = arrayToCsv(rows[0], rows.slice(1));
      expect(readRows(browser)).toEqual(expected);
      const edge = rows.map(values => values.map(escapeCSVValue).join(',')).join('\n');
      expect(readRows(edge)).toEqual(expected);
    }));

  it('keeps leading zeros, quotes and Unicode in BOM-prefixed CSV uploads', () =>
    check(fc.tuple(fc.nat({ max: 99999 }), text), ([number, model]) => {
      const serial = String(number).padStart(7, '0');
      const csv = Papa.unparse([{ Serial: serial, Model: model }], { quotes: true, newline: '\n' });
      const result = Papa.parse(stripBOM('\uFEFF' + csv), {
        header: true, dynamicTyping: false, skipEmptyLines: true, delimiter: ',', newline: '\n',
      });
      expect(result.errors).toEqual([]);
      expect(result.data).toEqual([{ Serial: serial, Model: model }]);
    }));

  it('maps a standard field once and records duplicate header positions', () =>
    check(fc.array(fc.constantFrom('Serial', 'serial', 'S/N', 'Model', 'model', 'Brand', 'Mfr', 'Site', 'Name', 'Bin Tag'),
      { minLength: 1, maxLength: 26 }), headers => {
      const mappings = autoMapHeaders(headers);
      expect(mappings.map(entry => entry.header)).toEqual(headers);
      const fields = mappings.filter(entry => entry.mappedTo !== 'custom').map(entry => entry.mappedTo);
      expect(new Set(fields).size).toBe(fields.length);
      const normalized = headers.map(normalizeHeader);
      mappings.forEach((entry, index) => {
        const matches = (key: string) => key === normalized[index];
        expect(entry.duplicateIndex).toBe(normalized.slice(0, index).filter(matches).length);
        expect(entry.isDuplicate).toBe(normalized.filter(matches).length > 1);
        if (entry.mappedTo === 'custom') expect(entry.customKey).toBe(toSnakeCase(entry.header));
      });
    }));

  it('generates stable normalized custom keys without changing source headers', () =>
    check(fc.string({ maxLength: 90 }), header => {
      const key = toSnakeCase(header);
      expect(key).toMatch(/^(?:[a-z0-9]+(?:_[a-z0-9]+)*)?$/);
      expect(toSnakeCase(key)).toBe(key);
      expect(autoMapHeaders([header])[0].header).toBe(header);
    }));
});

it('preserves header and error boundaries including standalone carriage returns', () =>
  check(fc.tuple(prefixed, cell, cell), ([header, value, reason]) => {
    const csv = errorReportCsv([{ row: 1, reason }], [{ [header]: value }]);
    const rows = readRows(csv);
    expect(rows).toEqual([[sanitizeSpreadsheetCell(header), '__ERROR__'],
      [sanitizeSpreadsheetCell(value), sanitizeSpreadsheetCell(reason)]]);
    const edge = buildCsvTable([{ value }], ['v', 'constructor'], { v: item => item.value }, { v: header });
    expect(readRows(edge)).toEqual(rows.map(columns => columns.slice(0, 1)));
  }));

it('keeps labels as text when a spreadsheet is written and reopened', async () => {
  const generated = errorReportCsv([{ row: 1, reason: '-label' }], [{ '@unit': ' +label' }]);
  const data = readRows(generated);
  const { sheet, rows } = await inspectWorkbook(await excelBlob([{ sheet: 'Errors', data }]));
  expect(rows('Errors')).toEqual(data);
  for (const ref of ['A1', 'A2', 'B2']) {
    expect(sheet('Errors').querySelector(`c[r="${ref}"]`)?.getAttribute('t')).toBe('s');
  }
  expect(rows('Errors')).toEqual([["'@unit", '__ERROR__'], ["' +label", "'-label"]]);
});
