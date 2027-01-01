import { useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Clock3, ReceiptText, WalletCards } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SimpleOrganizationContext } from '@/contexts/SimpleOrganizationContext';
import { getListPageCount } from '@/utils/listPagination';
import { isSingleUserShop } from '@/utils/singleUserShop';
import type { useWorkQueuePage } from '../hooks/useWorkQueuePage';

type Props = {
  navigation: ReturnType<typeof useWorkQueuePage>;
  query: {
    data?: { total: number };
    managedTeamsOnly: boolean;
    isPending: boolean;
    isError: boolean;
    refetch: () => void;
  };
  headline: string;
  description: string;
  instructions: string;
  children: ReactNode;
};

const cues = {
  payments: {
    region: 'Payment follow-up', action: 'payments', pager: 'Payment',
    subject: 'payment follow-ups', icon: WalletCards,
  },
  billing: {
    region: 'Completed work', action: 'completed work', pager: 'Billing',
    subject: 'completed jobs', icon: ReceiptText,
  },
  planning: {
    region: 'Work needing planning', action: 'planning', pager: 'Planning',
    subject: 'jobs needing planning', icon: CalendarClock,
  },
  followUp: {
    region: 'Work order follow-ups', action: 'follow-ups', pager: 'Follow-up',
    subject: 'work order follow-ups', icon: Clock3,
  },
};

export function WorkQueuePanel({ navigation, query, headline, description, instructions, children }: Props) {
  const { kind, page, pageSize, expanded, showPage } = navigation;
  const { data, managedTeamsOnly, isError, isPending, refetch } = query;
  const { region, action, pager, subject, icon: Icon } = cues[kind];
  const solo = isSingleUserShop(useContext(SimpleOrganizationContext)?.currentOrganization);
  const id = useId();
  const listHeading = useRef<HTMLParagraphElement>(null);
  const focusPage = useRef(false);
  const total = data?.total ?? 0;
  const pages = getListPageCount(total, pageSize);
  const outOfRange = total > 0 && page > pages;

  useEffect(() => {
    if (isError || isPending || !expanded) return;
    if (outOfRange) {
      showPage(1);
    } else if (focusPage.current && listHeading.current) {
      focusPage.current = false;
      listHeading.current.focus();
    }
  }, [expanded, isError, isPending, outOfRange, page, showPage]);

  const office = kind === 'billing' || kind === 'payments';
  const collapse = office ? 'Hide ' : 'Close ';
  const loading = isPending || outOfRange;
  if (!isError && !total && !(expanded && loading)) return null;
  const scope = solo ? 'Your shop.'
    : managedTeamsOnly ? 'Teams you manage.' : 'All teams, including equipment without a team.';
  const changePage = (target: number) => {
    focusPage.current = true;
    showPage(target);
  };

  return (
    <section aria-label={region} className="overflow-hidden rounded-lg border bg-card text-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-2 sm:gap-x-3">
        <div className={'flex items-center gap-2 sm:self-end' + (office ? ' max-sm:col-span-2' : '')}>
          <Icon aria-hidden className="hidden size-5 shrink-0 text-primary sm:block" />
          <p id={id + '-count'} role="status" className="font-semibold">
            {isError ? 'Could not load ' + subject + '.' : loading ? 'Loading ' + subject + '…' : headline}
          </p>
        </div>
        <Button
          type="button" variant="outline" size="sm"
          className={'min-h-11 sm:row-span-2' + (office ? ' max-sm:col-span-2 max-sm:row-start-3 max-sm:mt-2' : '')}
          aria-describedby={id + '-count ' + id + '-scope'}
          aria-expanded={isError ? undefined : expanded}
          aria-controls={expanded && !isError ? id : undefined}
          onClick={() => {
            if (isError) void refetch();
            else showPage(expanded ? null : 1);
          }}
        >
          {isError ? 'Retry ' : expanded ? collapse : 'Review '}{action}
        </Button>
        <p id={id + '-scope'} className="col-span-2 text-xs text-muted-foreground sm:col-span-1 sm:self-start sm:pl-7">
          {scope} {description}
        </p>
      </div>
      {expanded && !isError && (
        <div id={id} aria-busy={loading} className="border-t">
          {!loading && data && (
            <>
              <p ref={listHeading} tabIndex={-1} className="bg-muted/50 px-3 py-2 text-xs">
                {instructions}
              </p>
              {children}
              {pages > 1 && (
                <nav aria-label={pager + ' pages'} className="flex items-center justify-center gap-3 border-t px-3 py-1">
                  <Button
                    type="button" variant="ghost" size="icon" className="size-11"
                    aria-label={'Previous ' + pager.toLowerCase() + ' page'} disabled={page <= 1}
                    onClick={() => changePage(page - 1)}
                  >
                    <ChevronLeft aria-hidden />
                  </Button>
                  <span role="status" className="text-xs">Page {page} of {pages}</span>
                  <Button
                    type="button" variant="ghost" size="icon" className="size-11"
                    aria-label={'Next ' + pager.toLowerCase() + ' page'} disabled={page >= pages}
                    onClick={() => changePage(page + 1)}
                  >
                    <ChevronRight aria-hidden />
                  </Button>
                </nav>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
