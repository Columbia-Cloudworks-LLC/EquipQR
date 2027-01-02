import { arrayToCsv, downloadCsv } from './exportUtils';
import { FIELD_SYNONYMS, type ColumnMapping } from '@/types/csvImport';

/**
 * Normalize header text for comparison (case/space/punct-insensitive)
 */
export const normalizeHeader = (header: string): string => {
  return header
    .trim()
    .toLowerCase()
    .replace(/[_-]/g, ' ') // Convert underscores and hyphens to spaces first
    .replace(/\//g, ' ') // Convert forward slashes to spaces for S/N
    .replace(/[^\w\s]/g, '') // Remove special characters
    .replace(/\s+/g, ' '); // Normalize multiple spaces to single space
};

/**
 * Convert header to snake_case for JSONB keys
 */
export const toSnakeCase = (header: string): string => {
  return header
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^\w]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
};

/**
 * Auto-map headers to standard fields using synonyms
 */
export const autoMapHeaders = (headers: string[]): ColumnMapping[] => {
  const usedFields = new Set<string>();
  
  // Track duplicate headers
  const headerCounts = new Map<string, number>();
  const headerIndices = new Map<string, number[]>();
  
  headers.forEach((header, index) => {
    const normalized = normalizeHeader(header);
    if (!headerCounts.has(normalized)) {
      headerCounts.set(normalized, 0);
      headerIndices.set(normalized, []);
    }
    headerCounts.set(normalized, headerCounts.get(normalized)! + 1);
    headerIndices.get(normalized)!.push(index);
  });

  return headers.map((header, index) => {
    const normalized = normalizeHeader(header);
    const isDuplicate = headerCounts.get(normalized)! > 1;
    const duplicateIndex = headerIndices.get(normalized)!.indexOf(index);
    
    // Try to auto-map to standard fields
    for (const [field, synonyms] of Object.entries(FIELD_SYNONYMS)) {
      if (usedFields.has(field)) continue;
      
      if (synonyms.some(synonym => normalizeHeader(synonym) === normalized)) {
        usedFields.add(field);
        return {
          header,
          mappedTo: field as 'name' | 'manufacturer' | 'model' | 'serial' | 'location' | 'last_maintenance',
          isDuplicate,
          duplicateIndex
        };
      }
    }
    
    // Special heuristic for serial number fields - if header starts with "serial"
    if (!usedFields.has('serial') && (
      normalized.startsWith('serial') || 
      normalized.startsWith('sn') || 
      normalized.startsWith('s n')
    )) {
      usedFields.add('serial');
      return {
        header,
        mappedTo: 'serial',
        isDuplicate,
        duplicateIndex
      };
    }
    
    // Map to custom attribute
    return {
      header,
      mappedTo: 'custom' as const,
      customKey: toSnakeCase(header),
      isDuplicate,
      duplicateIndex
    };
  });
};

/**
 * Strip BOM from CSV content
 */
export const stripBOM = (content: string): string => {
  return content.replace(/^\uFEFF/, '');
};

/**
 * Generate unique import ID
 */
export const generateImportId = (): string => {
  return `import_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
};

/**
 * Download CSV file with error data
 */
export const downloadErrorsCSV = (
  errors: Array<{ row: number; reason: string }>,
  originalData: Record<string, string>[]
): void => {
  if (errors.length === 0) return;
  
  const csv = errorReportCsv(errors, originalData);
  downloadCsv(csv, "import_errors_" + new Date().toISOString().split('T')[0] + ".csv");
};

export function errorReportCsv(
  errors: Array<{ row: number; reason: string }>,
  originalData: Record<string, string>[],
): string {
  const keys = Object.keys(originalData[0] ?? {});
  let reason = '__ERROR__';
  while (keys.includes(reason)) reason += '_';
  const rows = errors.map(error => {
    const source = originalData[error.row - 1] ?? {};
    return [...keys.map(key => Object.hasOwn(source, key) ? source[key] : ''), error.reason];
  });
  return arrayToCsv([...keys, reason], rows);
}
