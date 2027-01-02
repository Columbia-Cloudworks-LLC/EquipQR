import { Button } from '@/components/ui/button';
import { useEffect, useState } from 'react';
import { useCookieConsent } from '@/contexts/CookieConsentContext';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useReviewMilestone } from '@/features/reviews/hooks/useReviewMilestone';
import {
  getGbpReviewUrl,
  isReviewPromptDismissed,
  markReviewPromptDismissed,
} from '@/features/reviews/lib/googleReviewPrompt';

/** Home is the only place we ask for feedback. Never cover an active task. */
export function GoogleReviewPrompt() {
  const { currentOrganization } = useOrganization();
  const { needsConsent } = useCookieConsent();
  const reviewUrl = getGbpReviewUrl();
  const [dismissed, setDismissed] = useState(isReviewPromptDismissed);
  const isOwnerOrAdmin =
    currentOrganization?.userRole === 'owner' || currentOrganization?.userRole === 'admin';
  const eligible =
    Boolean(reviewUrl) &&
    !needsConsent &&
    !dismissed &&
    isOwnerOrAdmin &&
    currentOrganization?.userStatus === 'active';

  const { data: milestoneReached } = useReviewMilestone(currentOrganization?.id, eligible);

  useEffect(() => {
    if (!eligible || !milestoneReached || !reviewUrl) return;
    markReviewPromptDismissed();
  }, [eligible, milestoneReached, reviewUrl]);

  if (!eligible || !milestoneReached || !reviewUrl) return null;

  return (
    <aside aria-label="Share feedback" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 text-sm">
      <p>Help other shops find EquipQR with a Google review.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" onClick={() => setDismissed(true)}>Not now</Button>
        <Button asChild variant="outline">
          <a href={reviewUrl} target="_blank" rel="noopener noreferrer" onClick={() => setDismissed(true)}>
            Leave a review
          </a>
        </Button>
      </div>
    </aside>
  );
}
