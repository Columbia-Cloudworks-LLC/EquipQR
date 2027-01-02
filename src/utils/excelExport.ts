import { validateWorkbook, type Worksheet } from '../../supabase/functions/_shared/spreadsheet';

export type { Worksheet };

export async function excelBlob(sheets: Worksheet[]): Promise<Blob> {
  validateWorkbook(sheets);
  const { default: writeExcelFile } = await import('write-excel-file/universal-single-thread');
  return writeExcelFile(sheets).toBlob();
}
