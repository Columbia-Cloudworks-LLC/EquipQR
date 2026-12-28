import React from 'react';
import { CardDescription } from '@/components/ui/card';
import type { AlternateGroupMemberSummary } from '@/features/inventory/types/inventory';

type AlternateGroupListCardContentProps = {
  description: string | null;
  notes: string | null;
  memberSummaries: AlternateGroupMemberSummary[] | undefined;
};

export function AlternateGroupListCardContent({
  description,
  notes,
  memberSummaries,
}: AlternateGroupListCardContentProps) {
  const hasMembers = (memberSummaries?.length ?? 0) > 0;

  if (hasMembers && memberSummaries) {
    return (
      <ul className="h-20 space-y-1 overflow-y-auto pr-2" aria-label="Parts in group">
        {memberSummaries.map((member) => (
          <li
            key={member.id}
            className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm leading-snug wrap-anywhere"
          >
            <span className="font-medium">{member.name}</span>
            {member.sku ? (
              <span className="font-mono text-xs text-muted-foreground">{member.sku}</span>
            ) : null}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <>
      {description ? (
        <CardDescription className="line-clamp-2">{description}</CardDescription>
      ) : null}
      {notes ? (
        <p className="text-sm text-muted-foreground line-clamp-2 mt-1">{notes}</p>
      ) : null}
      {!description && !notes ? (
        <p className="text-sm text-muted-foreground italic">No description</p>
      ) : null}
    </>
  );
}
