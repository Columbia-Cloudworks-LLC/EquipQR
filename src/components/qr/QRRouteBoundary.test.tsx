import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { expect, it } from 'vitest';
import { QRRouteBoundary } from './QRRouteBoundary';

function Destination() {
  const location = useLocation();
  return <p data-testid="destination">{location.pathname + location.search}</p>;
}
function openLink(path: string) {
  render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="*" element={<QRRouteBoundary><Destination /></QRRouteBoundary>} />
  </Routes></MemoryRouter>);
}

it.each(['/qr/equipment/id?org=a&org=b', '/qr/inventory/a/extra', '/qr/quick-form/bad%ZZ'])(
  'shows a local error without mounting the requested record for %s', path => {
    openLink(path);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByTestId('destination')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Get help' })).toHaveAttribute('href', '/support');
    expect(document.body.textContent).not.toContain(path);
  },
);

it('preserves the organization hint and renders the encoded legacy label as text', async () => {
  openLink('/qr/%41-12?org=shop');
  expect(await screen.findByText('/qr/equipment/A-12?org=shop')).toBeInTheDocument();
});
