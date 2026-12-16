import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@vitest-harness/utils/test-utils';
import { EstimateDraft, ShareEstimate } from './EstimateDraft';
import type { Estimate } from './api';
import ReviewEstimate from './ReviewEstimate';

const review = vi.hoisted(() => vi.fn());
vi.mock('./api', () => ({ reviewEstimate: review }));
vi.mock('./estimateToken', () => ({ estimateToken: 'demo-token' }));

const quote: Estimate = {
  shop: 'Example Shop', revision: 2, scope: 'Replace pump', total: 12500, state: 'pending',
  lines: [{ description: 'Labor', quantity: 1.25, cents: 10000 }], issuedAt: '2026-12-10T10:00:00Z',
  expiresAt: '2026-12-17T10:00:00Z', decidedAt: null, signer: null,
};

describe('repair estimate', () => {
  it('requires a fresh customer-facing review after editing a revision', async () => {
    const user = userEvent.setup();
    const issue = vi.fn();
    render(<EstimateDraft previous={quote} costs={[]} busy={false} onClose={vi.fn()} onIssue={issue} />);
    const consent = screen.getByRole('checkbox');
    const submit = screen.getByRole('button', { name: 'Create approval link' });
    expect(submit).toBeDisabled();
    await user.click(consent);
    await user.type(screen.getByLabelText('Scope of work'), ' in bay');
    expect(submit).toBeDisabled();
    await user.click(consent);
    await user.click(submit);
    expect(issue).toHaveBeenCalledWith({ scope: 'Replace pump in bay', revision: 2, lines: quote.lines });
  });

  it('uses the current preview origin with a fragment in both draft messages', () => {
    render(<ShareEstimate token="demo-token" close={vi.fn()} />);
    const link = window.location.origin + '/estimate#demo-token';
    expect(screen.getByLabelText('Private estimate link')).toHaveValue(link);
    for (const name of ['Email', 'Text']) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toContain(encodeURIComponent(link));
    }
  });

  it('clears consent after a decision change and records only a signed decision', async () => {
    const user = userEvent.setup();
    review.mockResolvedValueOnce(quote).mockResolvedValueOnce({
      ...quote, state: 'declined', decidedAt: '2026-12-11T10:45:00Z', signer: 'Pat Jones',
    });
    render(<ReviewEstimate />);
    await screen.findByText('Example Shop');
    const submit = screen.getByRole('button', { name: 'Sign and approve' });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText('Type your full name to sign'), 'Pat Jones');
    await user.click(screen.getByRole('checkbox'));
    expect(submit).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Decline' }));
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Sign and decline' }));
    await waitFor(() => expect(review).toHaveBeenLastCalledWith({
      p_token: 'demo-token', p_decision: 'declined', p_signer: 'Pat Jones', p_consent: true,
    }));
    expect(await screen.findByText('Pat Jones')).toBeVisible();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('never shows signing controls on a closed link', async () => {
    review.mockResolvedValueOnce(null);
    render(<ReviewEstimate />);
    expect(await screen.findByText('This link is no longer available')).toBeVisible();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
