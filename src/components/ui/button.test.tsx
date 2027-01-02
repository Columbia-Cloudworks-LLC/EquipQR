import { describe, it, expect } from 'vitest';
import { render } from '@vitest-harness/utils/test-utils';
import { screen } from '@testing-library/dom';
import { Button } from './button';

describe('Button', () => {
  it('applies minimum 44×44px touch target to default (primary) variant', () => {
    render(<Button>Create Work Order</Button>);
    const el = screen.getByRole('button', { name: /create work order/i });
    expect(el).toHaveClass('h-10', 'min-h-10');
    expect(el).toHaveClass('max-md:min-h-11', 'max-md:min-w-11');
    expect(el).toHaveClass('pointer-coarse:min-h-11', 'pointer-coarse:min-w-11');
  });

  it('keeps secondary buttons aligned and applies the same touch targets', () => {
    render(
      <Button variant="outline">Cancel</Button>
    );
    const el = screen.getByRole('button', { name: /cancel/i });
    expect(el).not.toHaveClass('min-h-11');
    expect(el).toHaveClass('max-md:min-h-11', 'max-md:min-w-11');
    expect(el).toHaveClass('pointer-coarse:min-h-11', 'pointer-coarse:min-w-11');
  });

  it('uses a thick focus-visible ring for keyboard users (mission-control contrast)', () => {
    render(<Button type="button">Save</Button>);
    const el = screen.getByRole('button', { name: /save/i });
    expect(el).toHaveClass('focus-visible:ring-[3px]');
  });
});