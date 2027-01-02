import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LandingHeader from '@/components/landing/LandingHeader';

function renderHeader() {
  return render(
    <MemoryRouter>
      <LandingHeader />
    </MemoryRouter>,
  );
}

describe('LandingHeader', () => {
  it('exposes Sign in and Start Free CTAs to /auth', () => {
    renderHeader();

    const header = screen.getByRole('banner');

    expect(within(header).getByRole('link', { name: /^Sign in$/i })).toHaveAttribute('href', '/auth?tab=signin');
    expect(within(header).getByRole('link', { name: /^Start Free$/i })).toHaveAttribute('href', '/auth?tab=signup');

    expect(within(header).getAllByRole('navigation')).toHaveLength(1);
    expect(within(screen.getByRole('navigation')).getAllByRole('link').map(link => link.getAttribute('href')))
      .toEqual(['/#features', '/how-it-works', '/pricing', '/security-and-data', '/field-proof', '/faq']);

    expect(within(header).queryByRole('link', { name: /^Get Started$/i })).not.toBeInTheDocument();
  });
});
