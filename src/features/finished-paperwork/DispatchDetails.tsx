import { formatInTimeZone } from 'date-fns-tz';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import type { Desk, Paper } from './contract';
import { dispatchProposal } from './dispatch';
import { sameVisits } from './matching';

interface Props {
  desk: Desk;
  paper: Paper;
  frozen: boolean;
  patch: (changes: Partial<Paper>) => void;
}

export function DispatchDetails({ desk, paper, frozen, patch }: Props) {
  const { timeZone } = useFormatTimestamp();
  const [applied, setApplied] = useState<string[]>([]);
  const { fields, labels } = dispatchProposal(
    desk,
    paper,
    formatInTimeZone(new Date(), timeZone || 'UTC', 'yyyy-MM-dd'),
    frozen,
  );
  if (!labels.length && !applied.length) return null;
  const matching = sameVisits(desk, { ...paper, ...fields });
  return (
    <section className="space-y-2 rounded-lg border bg-card p-4 text-sm">
      {labels.length ? (
        <>
          <h3 className="font-semibold">From the shop confirmation</h3>
          <ul>
            {labels.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
          <p>Only blank fields will be filled. Review holds and visits separately.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              patch(fields);
              setApplied(labels);
            }}
          >
            Use dispatch details
          </Button>
        </>
      ) : (
        <p role="status">Added to draft · {applied.join(' · ')}. Holds are unchanged.</p>
      )}
      {!!matching.length && !paper.workOrderId && (
        <p>
          {matching.length} matching {matching.length === 1 ? 'visit' : 'visits'} · Compare before creating
          another.
          {!labels.length && (
            <Button
              size="sm"
              variant="link"
              onClick={() => document.getElementById('paperwork-visits')?.scrollIntoView({ block: 'start' })}
            >
              Compare visits
            </Button>
          )}
        </p>
      )}
    </section>
  );
}
