import { useId, useState, type ReactNode, type ComponentProps } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type FieldProps = { title: string; hint?: ReactNode; className?: string };

export function Field({
  title,
  hint,
  className,
  children,
  ...input
}: FieldProps & Omit<ComponentProps<'input'>, 'title'>) {
  const id = useId();
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <label htmlFor={id} className="block text-sm font-medium">
        {title}
      </label>
      <Input autoComplete="off" {...input} id={id} aria-describedby={hint ? id + '-hint' : undefined} />
      {children}
      {hint && (
        <div id={id + '-hint'} className="text-xs leading-5 text-muted-foreground">
          {hint}
        </div>
      )}
    </div>
  );
}

export function Choice({
  title,
  hint,
  className,
  children,
  ...select
}: FieldProps & Omit<ComponentProps<'select'>, 'title'>) {
  const id = useId();
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <label htmlFor={id} className="block text-sm font-medium">
        {title}
      </label>
      <select
        id={id}
        className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 text-base focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 md:h-10 md:text-sm"
        aria-describedby={hint ? id + '-hint' : undefined}
        {...select}
      >
        {children}
      </select>
      {hint && (
        <div id={id + '-hint'} className="text-xs leading-5 text-muted-foreground">
          {hint}
        </div>
      )}
    </div>
  );
}

export function Heading({ step, children, extra }: { step: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <span className="flex size-6 items-center justify-center rounded-md bg-primary/15 font-mono text-xs tabular-nums">
          {step}
        </span>
        {children}
      </h2>
      {extra}
    </div>
  );
}

export function MoneyField({
  title,
  value,
  onChange,
  ...rest
}: FieldProps & {
  value?: number | null;
  onChange: (v: number | undefined) => void;
}) {
  const [invalid, setInvalid] = useState<string>();
  return (
    <Field
      {...rest}
      title={title}
      type="number"
      step="0.01"
      min={0}
      inputMode="decimal"
      aria-invalid={invalid != null}
      value={invalid ?? (value == null ? '' : value / 100)}
      placeholder="Unknown"
      onChange={(e) => {
        const raw = e.target.value;
        const amount = Math.round(Number(raw) * 100);
        if (raw && (!/^\d*(?:\.\d{0,2})?$/.test(raw) || !Number.isSafeInteger(amount))) {
          setInvalid(raw);
          return;
        }
        setInvalid(undefined);
        onChange(raw ? amount : undefined);
      }}
    >
      {invalid != null && (
        <p role="alert" className="text-sm text-destructive">
          Amount not saved. Enter a positive number with up to two decimal places or clear the field.
        </p>
      )}
    </Field>
  );
}
