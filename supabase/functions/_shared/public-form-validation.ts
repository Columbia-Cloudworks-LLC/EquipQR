/**
 * Deno mirror of src/features/public-forms/publicFormValidation.ts: required-field
 * validation shared by the operator check-in and quick-form edge functions.
 * public-form-mirrors.vitest.test.ts fails when the two copies drift.
 */

export type PublicFormInputType = "text" | "textarea" | "number" | "date" | "checkbox";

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

// Deno mirror of src/features/public-forms/publicFormValidation.ts (the browser bundle cannot import edge modules); public-form-mirrors.vitest.test.ts fails on drift.
// fallow-ignore-next-line code-duplication
export function isPublicInputValuePresent(
  value: unknown,
  inputType: PublicFormInputType,
): boolean {
  if (inputType === "checkbox") return typeof value === "boolean";
  if (inputType === "number") {
    return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
  }
  return typeof value === "string" && value.trim().length > 0;
}

export function publicTextLimit(type: PublicFormInputType): number | undefined {
  if (type === "text") return 500;
  if (type === "textarea") return 2000;
  return undefined;
}

function isCalendarDate(value: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith("0000")) return false;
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
    const empty = value == null || (typeof value === "string" && !value.trim());
    if (field.required === false && empty) continue;
    const limit = publicTextLimit(field.inputType);
    if (!isPublicInputValuePresent(value, field.inputType)) {
      if (!empty && field.inputType === "number") {
        errors.push(`Enter a valid number with fewer digits for "${field.label}".`);
        continue;
      }
      errors.push(empty ? `"${field.label}" is required.` : `Check the answer for "${field.label}".`);
    } else if (field.inputType === "date" && typeof value === "string" && !isCalendarDate(value)) {
      errors.push(`Enter a valid date for "${field.label}".`);
    } else if (limit && typeof value === "string" && value.length > limit) {
      errors.push(`Shorten "${field.label}" to ${limit} characters or fewer.`);
    }
  }
  return { isComplete: errors.length === 0, errors };
}
