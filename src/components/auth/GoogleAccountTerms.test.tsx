import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { mockAuthContextValue } from '@vitest-harness/utils/mock-provider-values';
import GoogleAccountTerms from './GoogleAccountTerms';

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/lib/termsAcceptanceRecording', () => ({
  userHasCurrentTermsAcceptanceRow: vi.fn(async () => false),
  recordTermsAcceptance: vi.fn(),
}));

describe('Google account review', () => {
  it('keeps the review open and allows retry when local sign-out fails', async () => {
    const onReviewed = vi.fn();
    const signOut = vi.fn().mockRejectedValueOnce(new Error('storage unavailable')).mockResolvedValueOnce(undefined);
    vi.mocked(useAuth).mockReturnValue({ ...mockAuthContextValue, signOut });
    render(<MemoryRouter><GoogleAccountTerms userId="signup-user" onReviewed={onReviewed} /></MemoryRouter>);
    await screen.findByRole('checkbox');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not confirm sign.out/i);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(onReviewed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
