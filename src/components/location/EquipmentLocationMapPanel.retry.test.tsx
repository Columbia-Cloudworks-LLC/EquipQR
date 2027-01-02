import React from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@vitest-harness/utils/test-utils';
import { EquipmentLocationMapPanel } from './EquipmentLocationMapPanel';

vi.mock('@/hooks/useGoogleMapsKey', () => ({
  useGoogleMapsKey: () => ({ googleMapsKey: 'test-key', isLoading: false, retry: vi.fn() }),
}));

vi.mock('@/features/equipment/hooks/useEquipmentLocationHistory', () => ({
  useLatestScanCoordinateFromHistory: () => ({}),
}));

// Exercise the real script loader and provider. Only replace the Google canvas,
// which also waits for useApiIsLoaded() before constructing a map.
vi.mock('@vis.gl/react-google-maps', async (importOriginal) => {
  const maps = await importOriginal<typeof import('@vis.gl/react-google-maps')>();
  return {
    ...maps,
    Map: function TestMap() {
      return maps.useApiIsLoaded() ? <div>Map ready</div> : null;
    },
  };
});

it('restores the map when the blocked Google script loads on retry', async () => {
  vi.stubGlobal('google', undefined);
  const scriptSelector = 'script[src^="https://maps.googleapis.com/maps/api/js?"]';
  try {
    render(
      <EquipmentLocationMapPanel
        equipment={{ id: 'eq-1', assigned_location_lat: 29.425, assigned_location_lng: -98.493 }}
        assignedTeam={null}
        organizationId="org-1"
      />,
    );
    const script = await waitFor(() => {
      const element = document.querySelector<HTMLScriptElement>(scriptSelector);
      if (!element) throw new Error('Waiting for Maps bootstrap');
      return element;
    });
    fireEvent.error(script);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByText('Map ready')).not.toBeInTheDocument();
    const directions = screen.getByTitle('Open in Google Maps');

    const importLibrary = vi.fn(async () => ({}));
    vi.stubGlobal('google', { maps: { importLibrary, Settings: { getInstance: () => ({}) } } });
    fireEvent.click(retry);

    await waitFor(() => expect(importLibrary).toHaveBeenCalledWith('maps'));
    expect(await screen.findByText('Map ready')).toBeInTheDocument();
    expect(screen.getByTitle('Open in Google Maps')).toBe(directions);
  } finally {
    document.querySelectorAll(scriptSelector).forEach((script) => script.remove());
    vi.unstubAllGlobals();
  }
});
