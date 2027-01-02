/**
 * Export Utilities
 *
 * Shared helpers for generating and triggering CSV/JSON file downloads.
 */

import { format } from 'date-fns';
import type { Json } from '@/integrations/supabase/types';
import { neutralizeCsvFormulaPrefix } from '../../supabase/functions/_shared/csv-export';

/**
 * Neutralize spreadsheet formula injection when a cell begins with =, +, -, or @.
 * Prefixing with an apostrophe forces spreadsheet clients to treat the value as text.
 */
export const sanitizeSpreadsheetCell = neutralizeCsvFormulaPrefix;

/**
 * Generate a CSV string from an array of header names and 2-D row data.
 * Cell values are quoted and internal quotes are escaped.
 */
export function arrayToCsv(headers: string[], rows: string[][]): string {
  const escapeCell = (value: string) =>
    `"${sanitizeSpreadsheetCell(value).replace(/"/g, '""')}"`;
  const headerRow = headers.map(escapeCell).join(',');
  const dataRows = rows.map((row) => row.map(escapeCell).join(','));
  return [headerRow, ...dataRows].join('\n');
}

/**
 * Trigger a CSV file download in the browser.
 */
export function downloadCsv(csvString: string, filename: string): void {
  const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename);
}

interface ShopArchive {
  version: 1;
  organizationId: string;
  exportedAt: string;
  counts: Record<string, number>;
  excludes: string[];
  records: Record<string, Record<string, Json>[]>;
}

/**
 * Trigger a JSON file download in the browser.
 */
export function downloadJson(
  data: ReadonlyArray<Readonly<Record<string, string | number | boolean | null | undefined>>> | ShopArchive,
  filename: string,
): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  downloadBlob(blob, filename);
}

/**
 * Build a datestamped filename.
 * e.g. filenameWithDate('equipment', 'csv') → 'equipment-2026-03-22.csv'
 */
export function filenameWithDate(base: string, extension: string): string {
  return `${base}-${format(new Date(), 'yyyy-MM-dd')}.${extension}`;
}

/** Trigger a browser file download from a Blob (revokes object URL after click). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface LetterPdfWriter {
  writeLine: (text: string, options?: { bold?: boolean; size?: number }) => void;
  addGap: (points: number) => void;
  doc: import('jspdf').jsPDF;
}

/** Letter-size jsPDF writer with wrapped lines and automatic page breaks. */
export async function createLetterPdfWriter({ unicodeFallback = false } = {}): Promise<LetterPdfWriter> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const margin = 48;
  const maxWidth = 520;
  let y = margin;

  const ensureSpace = () => {
    if (y > 720) {
      doc.addPage();
      y = margin;
    }
  };

  const writeLine = (text: string, options?: { bold?: boolean; size?: number }) => {
    const size = options?.size ?? 10;
    // Standard PDF Helvetica only covers WinAnsi. For unsupported characters
    // use the browser's font fallback and keep other lines selectable.
    if (unicodeFallback && /[^\u0020-\u007e\u00a0-\u00ff\r\n\t—•]/u.test(text)) {
      const canvas = document.createElement('canvas');
      const height = size + 4;
      canvas.width = maxWidth * 3;
      canvas.height = height * 3;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not render PDF text.');
      context.scale(3, 3);
      context.font = (options?.bold ? 'bold ' : '') + size + 'px sans-serif';
      const draw = (line: string) => {
        ensureSpace();
        context.clearRect(0, 0, maxWidth, height);
        context.fillText(line, 0, size + 1, maxWidth);
        doc.addImage(canvas, 'PNG', margin, y - size - 1, maxWidth, height, undefined, 'FAST');
        y += height;
      };
      const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      for (const paragraph of text.split(/\r?\n/)) {
        let line = '';
        let width = 0;
        for (const { segment } of graphemes.segment(paragraph)) {
          const advance = context.measureText(segment).width;
          if (line && width + advance > maxWidth) {
            draw(line);
            line = '';
            width = 0;
          }
          width += advance;
          line += segment;
        }
        draw(line);
      }
      return;
    }

    doc.setFont('helvetica', options?.bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const wrapped = doc.splitTextToSize(text, maxWidth) as string[];
    for (const line of wrapped) {
      ensureSpace();
      doc.text(line, margin, y);
      y += size + 4;
    }
  };

  return {
    writeLine,
    addGap: (points: number) => {
      y += points;
    },
    doc,
  };
}
