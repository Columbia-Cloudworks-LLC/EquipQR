import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { sampleTag } from '@/lib/landingImage';
import Landing from '@/pages/Landing';

function renderHome() {
  render(<MemoryRouter><Landing /></MemoryRouter>);
  return userEvent.setup();
}

describe('Public shop walkthrough', () => {
  it.each([
    ['equipqr.app', 'scan-sample.svg'],
    ['www.equipqr.app', 'scan-sample.svg'],
    ['preview.equipqr.app', 'scan-sample-preview.svg'],
    ['localhost', 'scan-sample-preview.svg'],
    ['equipqr-fix.vercel.app', 'scan-sample-preview.svg'],
  ])('uses the correct walkthrough tag on %s', (host, file) => {
    expect(sampleTag(host)).toBe(`/images/landing/${file}`);
  });

  it('presents a single static hero with a link to the sample and real product screens', async () => {
    const user = renderHome();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /try a sample repair/i })).toHaveAttribute('href', '/#sample-ticket');
    const tag = screen.getByRole('link', { name: /try the ex-014 repair/i });
    expect(tag).toHaveAttribute('href', '/#how-it-works');
    expect(within(tag).getByAltText('')).toHaveAttribute('src', screen.getByAltText(/sample qr code/i).getAttribute('src'));
    await user.click(screen.getByRole('button', { name: 'View scanned record' }));
    const screens = within(screen.getByRole('dialog'));
    expect(screens.getByRole('img', { name: /EX-014.*4,812.*4,750/ })).toHaveAttribute('src', '/images/landing/ex014-record.webp');
    expect(screens.getByRole('link', { name: 'Try the repair ticket' })).toHaveAttribute('href', '/how-it-works#how-it-works');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the selected parts and labor through office review and resets them for a new attempt', async () => {
    const user = renderHome();
    const steps = screen.getByRole('list', { name: 'How EquipQR works' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
    const scan = () => user.click(screen.getByRole('button', { name: /open sample ticket/i }));
    expect(screen.getByText(/No camera or sign-up needed/)).toBeVisible();
    await scan();
    expect(screen.getByText(/last service/i, { selector: '.shop-ticket-note' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Labor (hours)'), '2.5');
    await user.selectOptions(screen.getByLabelText('Hoses used'), '3');
    await user.click(screen.getByRole('button', { name: /log labor and parts/i }));
    expect(screen.getByText('2.5 hr')).toBeInTheDocument();
    expect(screen.getByText('Qty 3')).toBeInTheDocument();
    expect(screen.getByText(/Nothing was saved or sent/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Set up my shop' })).toHaveAttribute('href', '/auth?tab=signup');
    expect(within(steps).getAllByRole('listitem')[2]).toHaveAttribute('aria-current', 'step');
    await user.click(screen.getByRole('button', { name: /try again/i }));
    await scan();
    expect(screen.getByLabelText('Labor (hours)')).toHaveValue('1.5');
    expect(screen.getByLabelText('Hoses used')).toHaveValue('1');
  });

  it('keeps the comparison, proof, founder and exit terms easy to find', () => {
    renderHome();
    const table = screen.getByRole('table', { name: /compare shop/i });
    expect(within(table).getAllByRole('rowheader')).toHaveLength(5);
    expect(screen.getByText('Matt Hankins')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /try the repair walkthrough/i })).toHaveAttribute('href', '/how-it-works#how-it-works');
    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByRole('link', { name: /data export/i })).toHaveAttribute('href', '/security-and-data#export');
    expect(footer.getByRole('link', { name: /pledge/i })).toHaveAttribute('href', '/security-and-data#privacy');
    expect(footer.getByRole('link', { name: /changelog/i })).toHaveAttribute('href', '/releases');
    expect(footer.getByRole('link', { name: /founder/i })).toHaveAttribute('href', 'mailto:nicholas.king@columbiacloudworks.com');
    expect(footer.getByRole('button', { name: 'Product' })).toBeInTheDocument();
  });

  it('links each public feature once from the task groups', () => {
    renderHome();
    const links = within(screen.getByRole('navigation', { name: 'Feature guides' })).getAllByRole('link');
    expect(new Set(links.map(link => link.getAttribute('href'))).size).toBe(11);
    expect(links).toHaveLength(11);
  });

  it('offers the feature directory, five guides and account access in the mobile menu', async () => {
    const user = renderHome();
    // jsdom uses a fixed 1024px viewport, just above the mobile breakpoint.
    render(<style>{'.shop-header .shop-menu { display: flex; }'}</style>);
    await user.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const menu = within(screen.getByRole('navigation', { name: 'Mobile navigation' }));
    expect(menu.getAllByRole('link')).toHaveLength(8);
    expect(menu.getByRole('link', { name: 'Features' })).toHaveAttribute('href', '/#features');
    expect(menu.getByRole('link', { name: 'Start Free' })).toHaveAttribute('href', '/auth?tab=signup');
    await user.click(menu.getByRole('link', { name: 'Pricing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
