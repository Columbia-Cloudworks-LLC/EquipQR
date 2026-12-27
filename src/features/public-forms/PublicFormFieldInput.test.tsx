import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PublicFormFieldInput } from './PublicFormFieldInput';

it('keeps the original digits available for editing', () => {
  const onChange = vi.fn();
  render(<PublicFormFieldInput fieldId="hours" label="Hours" inputType="number" required value="" onChange={onChange} />);
  fireEvent.change(screen.getByLabelText(/Hours/), { target: { value: '9007199254740993' } });
  expect(onChange).toHaveBeenCalledWith('9007199254740993');
});

it('distinguishes a required No from a missing answer and includes the instructions', () => {
  const onChange = vi.fn();
  const field = { fieldId: 'leak', label: 'Any leaks?', helpText: 'Check below the machine.', onChange };
  const view = render(<PublicFormFieldInput {...field} inputType="checkbox" required value={undefined} />);
  expect(screen.getByRole('group')).toHaveAccessibleDescription(field.helpText);
  expect(screen.getByLabelText('Yes')).not.toBeChecked();
  expect(screen.getByLabelText('No')).not.toBeChecked();
  fireEvent.click(screen.getByLabelText('No'));
  expect(onChange).toHaveBeenCalledWith(false);
  view.rerender(<PublicFormFieldInput {...field} inputType="checkbox" required value={false} />);
  expect(screen.getByLabelText('No')).toBeChecked();
});

it('distinguishes optional No from Skip and allows clearing an answer', () => {
  const onChange = vi.fn();
  const field = { fieldId: 'optional', label: 'Any leaks?', onChange };
  const view = render(<PublicFormFieldInput {...field} inputType="checkbox" required={false} value={undefined} />);
  expect(screen.getByLabelText('Skip')).toBeChecked();
  fireEvent.click(screen.getByLabelText('No'));
  expect(onChange).toHaveBeenCalledWith(false);
  view.rerender(<PublicFormFieldInput {...field} inputType="checkbox" required={false} value={false} />);
  expect(screen.getByLabelText('No')).toBeChecked();
  fireEvent.click(screen.getByLabelText('Skip'));
  expect(onChange).toHaveBeenLastCalledWith(undefined);
});
