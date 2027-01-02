import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GoogleReviewPrompt } from './GoogleReviewPrompt';
import { GBP_REVIEW_PROMPT_STORAGE_KEY } from '@/features/reviews/lib/googleReviewPrompt';

const REVIEW_URL = 'https://g.page/r/Cf8iRdYNXzu1EBM/review';

const consent = vi.hoisted(() => ({ needsConsent: false }));
vi.mock('@/contexts/CookieConsentContext', () => ({ useCookieConsent: () => consent }));

const orgState = vi.hoisted(() => ({
  currentOrganization: {
    id: 'org-1',
    userRole: 'owner' as 'owner' | 'admin' | 'member',
    userStatus: 'active' as 'active' | 'pending' | 'inactive',
  } as {
    id: string;
    userRole: 'owner' | 'admin' | 'member';
    userStatus: 'active' | 'pending' | 'inactive';
  } | null,
}));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => orgState,
}));

const milestone = vi.hoisted(() => ({
  reached: true,
  calls: [] as Array<{ organizationId: string | undefined; enabled: boolean }>,
}));
vi.mock('@/features/reviews/hooks/useReviewMilestone', () => ({
  useReviewMilestone: (organizationId: string | undefined, enabled: boolean) => {
    milestone.calls.push({ organizationId, enabled });
    return { data: enabled ? milestone.reached : undefined };
  },
}));

describe('GoogleReviewPrompt', () => {
  beforeEach(() => {
    localStorage.clear();
    consent.needsConsent = false;
    milestone.reached = true;
    milestone.calls = [];
    orgState.currentOrganization = { id: 'org-1', userRole: 'owner', userStatus: 'active' };
    vi.stubEnv('VITE_GBP_REVIEW_URL', REVIEW_URL);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('prompts an owner once the milestone is reached and records it immediately', () => {
    render(<GoogleReviewPrompt />);

    expect(screen.getByRole('complementary', { name: 'Share feedback' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Leave a review' })).toHaveAttribute('href', REVIEW_URL);
    expect(screen.getByRole('link')).toHaveAttribute('target', '_blank');
    expect(localStorage.getItem(GBP_REVIEW_PROMPT_STORAGE_KEY)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('waits for the first-visit choice before asking for feedback', () => {
    consent.needsConsent = true;
    render(<GoogleReviewPrompt />);
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(localStorage.getItem(GBP_REVIEW_PROMPT_STORAGE_KEY)).toBeNull();
  });

  it('never prompts again after it was shown', () => {
    const first = render(<GoogleReviewPrompt />);
    first.unmount();
    render(<GoogleReviewPrompt />);

    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('prompts admins too', () => {
    orgState.currentOrganization = { id: 'org-1', userRole: 'admin', userStatus: 'active' };
    render(<GoogleReviewPrompt />);
    expect(screen.getByRole('complementary')).toBeVisible();
  });

  it('does not query or prompt for members', () => {
    orgState.currentOrganization = { id: 'org-1', userRole: 'member', userStatus: 'active' };
    render(<GoogleReviewPrompt />);

    expect(milestone.calls.every((call) => !call.enabled)).toBe(true);
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('does not prompt before the milestone', () => {
    milestone.reached = false;
    render(<GoogleReviewPrompt />);

    expect(screen.queryByRole('complementary')).toBeNull();
    expect(localStorage.getItem(GBP_REVIEW_PROMPT_STORAGE_KEY)).toBeNull();
  });

  it('does nothing when no review URL is configured', () => {
    vi.stubEnv('VITE_GBP_REVIEW_URL', '');
    render(<GoogleReviewPrompt />);

    expect(milestone.calls.every((call) => !call.enabled)).toBe(true);
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});
