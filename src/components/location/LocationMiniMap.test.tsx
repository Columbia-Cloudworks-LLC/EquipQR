import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LocationMiniMap } from './LocationMiniMap';

vi.mock('@vis.gl/react-google-maps', async (importOriginal) => ({
  ...await importOriginal<typeof import('@vis.gl/react-google-maps')>(),
  APIProvider: ({ children }: { children: React.ReactNode }) => children,
  Map: ({ onIdle }: { onIdle: () => void }) => (
    <button onClick={onIdle}>Finish rendering</button>
  ),
}));

it('offers a retry for a stalled map and stops the timer once the next map renders', () => {
  vi.useFakeTimers();
  try {
    render(
      <LocationMiniMap
        apiKey="test-key"
        mapHeight="180px"
        mapId="test-map"
        center={{ lat: 32.77, lng: -96.79 }}
        isDark={false}
        defaultZoom={15}
        zoomControl
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Loading map');
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(screen.getByText('Map unavailable')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByRole('status')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Finish rendering' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(30_000); });
    expect(screen.queryByText('Map unavailable')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finish rendering' })).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});
