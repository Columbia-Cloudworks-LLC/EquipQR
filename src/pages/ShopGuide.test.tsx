import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { shopPages } from '@/lib/shopPages';
import { MARKETING_ROUTES } from '@/lib/marketingRoutes';
import ShopGuide from './ShopGuide';

describe('Shop guides', () => {
  it.each(shopPages)('keeps $path consistent with search, navigation and signup', page => {
    render(<MemoryRouter initialEntries={[page.path]}><ShopGuide page={page} /></MemoryRouter>);
    expect(MARKETING_ROUTES.find(route => route.path === page.path)).toMatchObject(page);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(page.heading);
    expect(document.querySelector('link[rel=canonical]')).toHaveAttribute('href', 'https://equipqr.app' + page.path);
    expect(document.querySelector('header [aria-current=page]')).toHaveTextContent(page.navLabel);
    for (const shortcut of document.querySelectorAll<HTMLAnchorElement>('.guide-links a')) {
      if (shortcut.hash) expect(document.getElementById(shortcut.hash.slice(1))).toBeInTheDocument();
    }
    for (const link of screen.getAllByRole('link', { name: 'Start Free' })) {
      expect(link).toHaveAttribute('href', '/auth?tab=signup');
    }
    expect(document.body).not.toHaveTextContent(/vibe-coded|AI-powered|revolutionary|next-gen|contact sales|book a demo/i);
  });

  it('links the paperwork guide to offline and record export instructions', () => {
    const page = shopPages.find(item => item.path === '/how-it-works')!;
    render(<MemoryRouter initialEntries={[page.path]}><ShopGuide page={page} /></MemoryRouter>);
    const guide = screen.getByRole('region', { name: 'What paperwork can EquipQR replace?' });
    expect(guide).toHaveAttribute('id', 'paperwork');
    expect(within(guide).getByRole('link', { name: 'Working offline' })).toHaveAttribute('href', '/how-it-works#offline');
    expect(within(guide).getByRole('link', { name: 'How to keep your records' })).toHaveAttribute('href', '/security-and-data#export');
  });

  it('publishes the same seven questions to search engines and visitors', () => {
    const page = shopPages.find(item => item.path === '/faq')!;
    render(<MemoryRouter><ShopGuide page={page} /></MemoryRouter>);
    const summaries = document.querySelectorAll('details summary');
    const schema = document.querySelector('[data-equipqr-jsonld="shop-faq"]');
    expect(summaries).toHaveLength(7);
    for (const summary of summaries) expect(schema).toHaveTextContent(summary.textContent!);
  });
});
