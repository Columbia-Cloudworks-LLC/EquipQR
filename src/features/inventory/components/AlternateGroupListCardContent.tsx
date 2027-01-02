import React from 'react';
import { Link } from 'react-router-dom';
import { CardDescription } from '@/components/ui/card';
import type { AlternateGroupMemberSummary } from '@/features/inventory/types/inventory';

type AlternateGroupListCardContentProps = {
  groupId: string;
  description: string | null;
  notes: string | null;
  memberSummaries: AlternateGroupMemberSummary[] | undefined;
};

export function AlternateGroupListCardContent({
  groupId,
  description,
  notes,
  memberSummaries,
}: AlternateGroupListCardContentProps) {
  const previewCount = 4;
  if (memberSummaries?.length) {
    return (
      <>
        <ul className="space-y-1" aria-label="Parts in group">
          {memberSummaries.slice(0, previewCount).map((member) => (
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
        {memberSummaries.length > previewCount && (
          <Link
            className="mt-2 inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline"
            to={`/dashboard/alternate-groups/${groupId}`}
            onClick={(event) => event.stopPropagation()}
          >
            View all {memberSummaries.length} parts
          </Link>
        )}
      </>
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
