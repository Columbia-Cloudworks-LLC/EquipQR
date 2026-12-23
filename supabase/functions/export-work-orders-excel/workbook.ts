import writeExcelFile from "npm:write-excel-file@4.1.21/universal-single-thread";
import { validateWorkbook, type SpreadsheetCell, type Worksheet } from "../_shared/spreadsheet.ts";
import {
  WORKSHEET_NAMES,
  WORKSHEET_HEADERS,
  summaryRowToArray,
  laborRowToArray,
  costRowToArray,
  pmRowToArray,
  timelineRowToArray,
  equipmentRowToArray,
  type AllExportRows,
  type WorksheetKey,
} from "../_shared/work-orders-export-data.ts";

function worksheet(key: WorksheetKey, rows: SpreadsheetCell[][]): Worksheet {
  const headers = [...WORKSHEET_HEADERS[key]];
  const columns = headers.map((header, index) => {
    const longest = rows.reduce((width, row) => Math.max(width, String(row[index] ?? "").length), header.length);
    return { width: Math.min(longest + 2, 50) };
  });
  return { sheet: WORKSHEET_NAMES[key], data: [headers, ...rows], columns };
}

export async function generateWorkbook(rows: AllExportRows, selected?: WorksheetKey[]): Promise<ArrayBuffer> {
  const include = (key: WorksheetKey) => !selected?.length || selected.includes(key);
  const sheets: Worksheet[] = [];
  if (include("SUMMARY")) sheets.push(worksheet("SUMMARY", rows.summaryRows.map(summaryRowToArray)));
  if (include("LABOR")) sheets.push(worksheet("LABOR", rows.laborRows.map(laborRowToArray)));
  if (include("COSTS")) {
    const costs = worksheet("COSTS", rows.costRows.map(costRowToArray));
    if (rows.costRows.length > 0) {
      const totalQty = rows.costRows.reduce((sum, row) => sum + row.quantity, 0);
      const totalCost = rows.costRows.reduce((sum, row) => sum + row.totalPrice, 0);
      costs.data.push(["", "", "", "TOTAL", totalQty, "", totalCost, "", "", ""]);
    }
    sheets.push(costs);
  }
  if (include("PM_CHECKLISTS")) sheets.push(worksheet("PM_CHECKLISTS", rows.pmRows.map(pmRowToArray)));
  if (include("TIMELINE")) sheets.push(worksheet("TIMELINE", rows.timelineRows.map(timelineRowToArray)));
  if (include("EQUIPMENT")) sheets.push(worksheet("EQUIPMENT", rows.equipmentRows.map(equipmentRowToArray)));

  validateWorkbook(sheets);
  return writeExcelFile(sheets).toArrayBuffer();
}
