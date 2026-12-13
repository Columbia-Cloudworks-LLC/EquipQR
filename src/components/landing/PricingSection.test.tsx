import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ShopPlan } from './ShopSections';

describe('Shop pricing', () => {
  it.each([false, true])('shows the same price, allowance and self-service terms (full page %s)', full => {
    render(<MemoryRouter><ShopPlan full={full} /></MemoryRouter>);
    expect(document.getElementById('pricing')).toHaveTextContent('$0 / month');
    expect(screen.getByText(/Unlimited users and 5 GB/)).toBeInTheDocument();
    expect(screen.getByText(/Cancel anytime/)).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', full ? '/auth?tab=signup' : '/pricing');
  });
});
