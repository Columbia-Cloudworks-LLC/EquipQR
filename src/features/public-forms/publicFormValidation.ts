/**
 * Shared required-field validation for public token-gated forms
 * (operator daily check-ins #1091, quick forms #1184). The edge functions keep
 * a Deno mirror in supabase/functions/_shared/public-form-validation.ts;
 * supabase/functions/_shared/public-form-mirrors.vitest.test.ts fails when they drift.
 */

export type PublicFormInputType = 'text' | 'textarea' | 'number' | 'date' | 'checkbox';

export interface RequiredInputField {
  id: string;
  label: string;
  inputType: PublicFormInputType;
  required?: boolean;
}

export interface PublicFormValidationResult {
  isComplete: boolean;
  errors: string[];
}

// Compare significant digits and scale. Formatting differences like 1.20 vs
// 1.2 are fine, but a number that would change on the wire must stay invalid.
function decimalParts(value: string): string {
  const [mantissa, exponent = '0'] = value.replace(/^[+-]/, '').split(/[eE]/);
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const scale = digits.length - fraction.length + Number(exponent);
  let end = digits.length;
  while (digits[end - 1] === '0') end--;
  return digits.slice(0, end) + 'e' + scale;
}

/** Preserve the editable text separately. Invalid numbers remain strings so validation blocks them. */
export function preparePublicAnswers(
  fields: { id: string; inputType?: PublicFormInputType }[],
  draft: Record<string, unknown>,
): Record<string, unknown> {
  const answers = { ...draft };
  for (const field of fields) {
    const raw = draft[field.id];
    if (field.inputType !== 'number' || typeof raw !== 'string' || !raw.trim()) continue;
    const text = raw.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) continue;
    const number = Number(text);
    if (Number.isFinite(number) && decimalParts(text) === decimalParts(String(number))) {
      answers[field.id] = number;
    }
  }
  return answers;
}

export function isPublicInputValuePresent(
  value: unknown,
  inputType: PublicFormInputType,
): boolean {
  if (inputType === 'checkbox') return typeof value === 'boolean';
  if (inputType === 'number') {
    return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
  }
  return typeof value === 'string' && value.trim().length > 0;
}

export function publicTextLimit(type: PublicFormInputType): number | undefined {
  if (type === 'text') return 500;
  if (type === 'textarea') return 2000;
  return undefined;
}

function isCalendarDate(value: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

/** Optional fields can be empty. Every supplied answer must fit the saved representation. */
export function validateRequiredInputFields(
  fields: RequiredInputField[],
  values: Record<string, unknown>,
): PublicFormValidationResult {
  const errors: string[] = [];
  for (const field of fields) {
    const value = values[field.id];
    const empty = value == null || (typeof value === 'string' && !value.trim());
    if (field.required === false && empty) continue;
    const limit = publicTextLimit(field.inputType);
    if (!isPublicInputValuePresent(value, field.inputType)) {
      if (!empty && field.inputType === 'number') {
        errors.push(`Enter a valid number with fewer digits for "${field.label}".`);
        continue;
      }
      errors.push(empty ? `"${field.label}" is required.` : `Check the answer for "${field.label}".`);
    } else if (field.inputType === 'date' && typeof value === 'string' && !isCalendarDate(value)) {
      errors.push(`Enter a valid date for "${field.label}".`);
    } else if (limit && typeof value === 'string' && value.length > limit) {
      errors.push(`Shorten "${field.label}" to ${limit} characters or fewer.`);
    }
  }
  return { isComplete: errors.length === 0, errors };
}
