/**
 * Shared input renderer for public token-gated forms (operator check-ins,
 * quick forms). Renders the right control for the field's input type with
 * consistent label / help-text treatment.
 */

import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { PublicFormInputType } from './publicFormValidation';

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
  if (inputType === 'checkbox' && required) {
    return (
      <fieldset aria-describedby={helpId}>
        <legend className="text-sm font-medium">{label} *</legend>
        {helpText && <p id={helpId} className="text-sm text-muted-foreground">{helpText}</p>}
        <div className="mt-2 flex gap-3">
          {[true, false].map(answer => (
            <label key={String(answer)} className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-md border px-3 has-checked:border-primary">
              <input type="radio" name={fieldId} value={String(answer)} required
                checked={value === answer} onChange={() => onChange(answer)} />
              {answer ? 'Yes' : 'No'}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }

  if (inputType === 'checkbox') {
    return (
      <div className="flex items-center gap-2">
        <Checkbox
          id={fieldId}
          aria-describedby={helpId}
          checked={value === true}
          onCheckedChange={(checked) => onChange(checked === true)}
        />
        <div>
          <Label htmlFor={fieldId}>{label}</Label>
          {helpText && <p id={helpId} className="text-sm text-muted-foreground">{helpText}</p>}
        </div>
      </div>
    );
  }

  if (inputType === 'textarea') {
    return (
      <div className="space-y-2">
        <Label htmlFor={fieldId}>{label}{required ? ' *' : ''}</Label>
        {helpText && <p id={helpId} className="text-sm text-muted-foreground">{helpText}</p>}
        <Textarea
          id={fieldId}
          required={required}
          aria-describedby={helpId}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
        />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={fieldId}>{label}{required ? ' *' : ''}</Label>
      {helpText && <p id={helpId} className="text-sm text-muted-foreground">{helpText}</p>}
      <Input
        id={fieldId}
        aria-describedby={helpId}
        required={required}
        type={inputType === 'number' ? 'number' : inputType === 'date' ? 'date' : 'text'}
        step={inputType === 'number' ? 'any' : undefined}
        inputMode={inputType === 'number' ? 'decimal' : undefined}
        value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
        onChange={(e) =>
          onChange(
            inputType === 'number'
              ? e.target.value.trim() === ''
                ? ''
                : Number(e.target.value)
              : e.target.value,
          )
        }
      />
    </div>
  );
}
