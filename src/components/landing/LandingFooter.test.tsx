import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LandingFooter from '@/components/landing/LandingFooter';

describe('LandingFooter', () => {
  it('applies the same rest-state underline classes to every footer link', () => {
    render(
      <MemoryRouter>
        <LandingFooter />
      </MemoryRouter>,
    );

    const footer = screen.getByRole('contentinfo');
    const links = within(footer).getAllByRole('link');

    expect(within(footer).getByRole('link', { name: /help center/i }))
      .toHaveAttribute('href', 'http://localhost:5174/product');
    expect(links.length).toBeGreaterThan(0);

    for (const link of links) {
      expect(link).toHaveClass('no-underline');
      expect(link).toHaveClass('text-muted-foreground');
      expect(link).not.toHaveClass('underline');
    }
  });
});
