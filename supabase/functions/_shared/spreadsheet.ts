// Only application code chooses tab names, column widths and layout. The writer
// also accepts cell objects with formulas, so check runtime values from JSON.
export type SpreadsheetCell = string | number | boolean | null | undefined;

export interface Worksheet {
  sheet: string;
  data: SpreadsheetCell[][];
  columns?: { width: number }[];
}

export function validateWorkbook(sheets: Worksheet[]): void {
  if (sheets.length === 0) {
    throw new Error('Workbook generation produced no worksheets');
  }
  for (const { data } of sheets) {
    for (const row of data) {
      for (const cell of row) {
        if (cell == null || typeof cell === 'string' || typeof cell === 'boolean' || Number.isFinite(cell)) continue;
        throw new TypeError('Expected a plain spreadsheet value');
      }
    }
  }
}
