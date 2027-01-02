/**
 * Shared input renderer for public token-gated forms (operator check-ins,
 * quick forms). Renders the right control for the field's input type with
 * consistent label / help-text treatment.
 */

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { publicTextLimit, type PublicFormInputType } from './publicFormValidation';

export interface PublicFormFieldInputProps {
  fieldId: string;
  label: string;
  inputType: PublicFormInputType;
  required: boolean;
  helpText?: string;
  value: unknown;
  onChange: (value: unknown) => void;
}

export function PublicFormFieldInput({
  fieldId,
  label,
  inputType,
  required,
  helpText,
  value,
  onChange,
}: PublicFormFieldInputProps) {
  const helpId = helpText ? fieldId + '-help' : undefined;
  if (inputType === 'checkbox') {
    const choices = required ? [true, false] : [true, false, null];
    return (
      <fieldset aria-describedby={helpId}>
        <legend className="text-sm font-medium">{label}{required ? ' *' : ' (optional)'}</legend>
        {helpText && <p id={helpId} className="text-sm text-muted-foreground">{helpText}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          {choices.map(answer => (
            <label key={String(answer)} className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border px-2 has-checked:border-primary">
              <input type="radio" name={fieldId} value={String(answer)} required={required}
                checked={answer === null ? value == null : value === answer}
                onChange={() => onChange(answer ?? undefined)} />
              {answer === null ? 'Skip' : answer ? 'Yes' : 'No'}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }

  const limit = publicTextLimit(inputType);
  const length = typeof value === 'string' ? value.length : 0;
  const countId = limit ? fieldId + '-length' : undefined;
  const describedBy = [helpId, countId].filter(Boolean).join(' ') || undefined;
  const overLimit = Boolean(limit && length > limit);
  const counter = limit && (
    <p id={countId} className={overLimit ? 'text-sm text-destructive' : 'text-xs text-muted-foreground'}>
      {length} / {limit} characters
    </p>
  );

  if (inputType === 'textarea') {
    return (
      <div className="space-y-2">
        <Label htmlFor={fieldId}>{label}{required ? ' *' : ''}</Label>
        {helpText && <p id={helpId} className="text-sm text-muted-foreground">{helpText}</p>}
        <Textarea
          id={fieldId}
          required={required}
          aria-invalid={overLimit}
          aria-describedby={describedBy}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
        />
        {counter}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={fieldId}>{label}{required ? ' *' : ''}</Label>
      {helpText && <p id={helpId} className="text-sm text-muted-foreground">{helpText}</p>}
      <Input
        id={fieldId}
        aria-invalid={overLimit}
        aria-describedby={describedBy}
        required={required}
        type={inputType === 'date' ? 'date' : 'text'}
        inputMode={inputType === 'number' ? 'decimal' : undefined}
        value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
        onChange={(e) => onChange(e.target.value)}
      />
      {counter}
    </div>
  );
}
