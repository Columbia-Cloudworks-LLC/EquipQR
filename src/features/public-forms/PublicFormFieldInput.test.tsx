import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PublicFormFieldInput } from './PublicFormFieldInput';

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
