import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { Button } from '@/components/ui/button';
import type { UnifiedMember } from '../utils/buildUnifiedMembers';

const labels: Record<string, string> = {
  failed: 'Email failed',
  accepted: 'Email accepted by provider',
  sending: 'Sending email…',
  in_app: 'In-app invitation',
  unconfirmed: 'Email unconfirmed',
};

export function InvitationDelivery({ member, onRetry, busy }: {
  member: UnifiedMember;
  onRetry: (id: string) => void;
  busy: boolean;
}) {
  const { formatDateTime } = useFormatTimestamp();
  if (member.type !== 'invitation') return null;
  const state = member.email.toLowerCase().endsWith('.test') ? 'in_app' : member.deliveryStatus ?? 'unconfirmed';
  const failed = state === 'failed' || state === 'unconfirmed';
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
      <span className={failed ? 'font-medium text-destructive' : undefined}>{labels[state]}</span>
      {member.attemptedAt && <time dateTime={member.attemptedAt}>{formatDateTime(member.attemptedAt)}</time>}
      {failed && (
        <Button type="button" variant="link" size="sm" className="h-8 px-0" aria-label={`Retry email to ${member.email}`}
          disabled={busy} onClick={() => onRetry(member.id)}>Retry email</Button>
      )}
    </div>
  );
}
