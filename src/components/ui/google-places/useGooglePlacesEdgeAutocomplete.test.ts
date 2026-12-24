import { act, renderHook } from '@testing-library/react';
import { deferred } from '@vitest-harness/utils/deferred';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPlaceDetails, fetchPredictions } from '@/services/placesAutocompleteService';
import { useGooglePlacesEdgeAutocomplete } from './useGooglePlacesEdgeAutocomplete';

vi.mock('@/services/placesAutocompleteService', () => ({
  fetchPlaceDetails: vi.fn(),
  fetchPredictions: vi.fn(),
}));

const yard = {
  place_id: 'old', description: 'Old yard',
  structured_formatting: { main_text: 'Old yard', secondary_text: '' },
};
const place = { formatted_address: 'Old yard', street: '', city: '', state: '', country: '', lat: 10, lng: 20 };

function setup() {
  const onPlaceSelect = vi.fn();
  const onClear = vi.fn();
  const input = vi.fn();
  const { result, unmount } = renderHook(() => useGooglePlacesEdgeAutocomplete({ onPlaceSelect, onClear }));
  return { result, unmount, input, onPlaceSelect, onClear };
}

describe('place lookup lifetime', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); });

  it.each(['success', 'fallback', 'error'])('ignores late details after clear (%s)', async outcome => {
    const pending = deferred<typeof place | null>();
    vi.mocked(fetchPlaceDetails).mockReturnValueOnce(pending.promise);
    const { result, input, onPlaceSelect, onClear } = setup();
    act(() => { void result.current.handleSelectPrediction(yard, input); });
    act(() => result.current.handleInputChange('', input));
    expect(onClear).toHaveBeenCalledTimes(1);
    await act(async () => {
      if (outcome === 'error') pending.reject(new Error('Timeout'));
      else pending.resolve(outcome === 'success' ? place : null);
    });
    expect(input).toHaveBeenLastCalledWith('');
    expect(onPlaceSelect).not.toHaveBeenCalled();
    expect(result.current.fetchingDetails).toBe(false);
  });

  it('keeps newer suggestions when searches finish out of order', async () => {
    const pending = deferred<typeof yard[]>();
    const newer = { ...yard, place_id: 'new', description: 'New yard' };
    vi.mocked(fetchPredictions).mockReturnValueOnce(pending.promise).mockResolvedValueOnce([newer]);
    const { result, input } = setup();
    for (const term of ['Old', 'New']) {
      act(() => result.current.handleInputChange(term, input));
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    }
    await act(async () => { pending.resolve([yard]); });
    expect(result.current.predictions).toEqual([newer]);
  });

  it('cancels pending searches and ignores selections after unmount', async () => {
    const pending = deferred<typeof place>();
    vi.mocked(fetchPlaceDetails).mockReturnValueOnce(pending.promise);
    const { result, input, onPlaceSelect, unmount } = setup();
    act(() => result.current.handleInputChange('Old', input));
    act(() => result.current.handleInputChange('', input));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(fetchPredictions).not.toHaveBeenCalled();
    act(() => { void result.current.handleSelectPrediction(yard, input); });
    unmount();
    pending.resolve(place);
    await pending.promise;
    expect(onPlaceSelect).not.toHaveBeenCalled();
  });
});
