/** Keep hours and part counts when an imported service narrative quotes a price. */
export function serviceText(text: string): string {
  return text.replace(/(?:[$£€]|\bUSD\s*)\s*\d[\d,.]*(?:\s*(?:\/|per\s+)\s*(?:hr|hour|unit))?|\b\d[\d,.]*\s*(?:USD|dollars?|\/hr)\b/gi, '[price hidden]');
}

export function fieldWorkOrder<T extends {description?: string | null; title?: string | null}>(row: T): T {
  const copy = {...row};
  if (copy.description) copy.description = serviceText(copy.description);
  if (copy.title) copy.title = serviceText(copy.title);
  for (const key of Object.keys(copy)) {
    if (/^(?:quickbooks_?invoice|invoice_?(?:status|balance|paid|sent|due|sync|last|number|id|total))/i.test(key)) {
      Reflect.set(copy, key, null);
    }
  }
  return copy;
}
