import { Field } from './Controls';
import type { Fields } from './model';

export function useFields(data: Fields, update: (patch: Fields) => void) {
  return (key: string, label: string, type = 'text', options?: string[]) => (
    <Field
      key={key}
      label={label}
      type={type}
      value={data[key]}
      options={options}
      onChange={(v) => update({ [key]: v })}
      {...(type === 'number' ? { min: 0, step: 'any' } : {})}
    />
  );
}
