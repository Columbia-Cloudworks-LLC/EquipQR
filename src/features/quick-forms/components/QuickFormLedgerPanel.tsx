import React, { useMemo, useState } from 'react';
import { Download, Eye, FileDown, FileSpreadsheet, FileText, Inbox } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import EmptyState from '@/components/ui/empty-state';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { QuickFormRequestNotice } from '@/features/quick-forms/components/QuickFormRequestNotice';
import { useQuickFormSubmissions } from '@/features/quick-forms/hooks/useQuickFormSubmissions';
import {
  downloadQuickFormSubmissionsCsv,
  downloadQuickFormSubmissionsExcel,
  downloadQuickFormSubmissionsPdf,
} from '@/features/quick-forms/services/quickFormExportService';
import { listAllQuickFormSubmissions } from '@/features/quick-forms/services/quickFormSubmissionsService';
import { formatQuickFormValue } from '@/features/quick-forms/types/quickForm';
import type { QuickForm } from '@/features/quick-forms/services/quickFormsService';
import type { QuickFormSubmission } from '@/features/quick-forms/services/quickFormSubmissionsService';
import { logger } from '@/utils/logger';

type LedgerRangeKey = 'last_7d' | 'last_30d' | 'all';

const RANGE_OPTIONS: { value: LedgerRangeKey; label: string }[] = [
  { value: 'last_7d', label: 'Last 7 days' },
  { value: 'last_30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
];

function rangeToDateFrom(range: LedgerRangeKey): string | undefined {
  if (range === 'all') return undefined;
  const days = range === 'last_7d' ? 7 : 30;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

export interface QuickFormLedgerPanelProps {
  organizationId: string;
  forms: QuickForm[];
}

/** Admin-only submissions ledger with per-form filter, date range, and exports (#1184). */
export function QuickFormLedgerPanel({ organizationId, forms }: QuickFormLedgerPanelProps) {
  const { formatDateTime } = useFormatTimestamp();
  const [formFilter, setFormFilter] = useState<string>('all');
  const [range, setRange] = useState<LedgerRangeKey>('last_30d');
  const [viewing, setViewing] = useState<QuickFormSubmission | null>(null);
  const [exporting, setExporting] = useState(false);

  const filters = useMemo(
    () => ({
      quickFormId: formFilter === 'all' ? undefined : formFilter,
      dateFrom: rangeToDateFrom(range),
    }),
    [formFilter, range],
  );

  const filtered = formFilter !== 'all' || range !== 'all';
  const submissionsQuery = useQuickFormSubmissions(organizationId, filters);
  const submissions = submissionsQuery.data?.pages.flatMap((page) => page.submissions) ?? [];
  const totalCount = submissionsQuery.data?.pages[0]?.totalCount ?? 0;
  const showInitialError = submissionsQuery.isLoadingError
    || (submissionsQuery.isError && submissionsQuery.data === undefined);
  const refreshFailed = submissionsQuery.isRefetchError || submissionsQuery.isFetchNextPageError;

  const handleExport = async (format: 'csv' | 'excel' | 'pdf') => {
    if (totalCount === 0 || exporting) return;
    setExporting(true);
    try {
      const matching = await listAllQuickFormSubmissions(organizationId, filters);
      if (format === 'csv') {
        downloadQuickFormSubmissionsCsv(matching);
      } else if (format === 'excel') {
        await downloadQuickFormSubmissionsExcel(matching);
      } else {
        await downloadQuickFormSubmissionsPdf(matching);
      }
      toast.success(`Exported ${matching.length} submissions`);
    } catch (error) {
      logger.error('Quick form ledger export failed', error);
      toast.error('Export failed. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Submission ledger</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={formFilter} onValueChange={setFormFilter}>
              <SelectTrigger className="w-52 max-w-full truncate" aria-label="Filter by form">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All forms</SelectItem>
                {forms.map((form) => (
                  <SelectItem key={form.id} value={form.id}>
                    {form.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={range} onValueChange={(value) => setRange(value as LedgerRangeKey)}>
              <SelectTrigger className="w-40" aria-label="Date range">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RANGE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={totalCount === 0 || exporting || showInitialError}>
                  <Download className="h-4 w-4 mr-2" />
                  {exporting ? 'Exporting…' : 'Export'}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => void handleExport('csv')}>
                  <FileText className="h-4 w-4 mr-2" />
                  CSV (.csv)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void handleExport('excel')}>
                  <FileSpreadsheet className="h-4 w-4 mr-2" />
                  Excel (.xlsx)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void handleExport('pdf')}>
                  <FileDown className="h-4 w-4 mr-2" />
                  PDF (.pdf)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {submissionsQuery.isPending && submissionsQuery.data === undefined ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : showInitialError ? (
          <QuickFormRequestNotice
            title="Couldn't load submissions"
            description="The submission ledger request failed. Try again to load matching responses."
            onRetry={() => void submissionsQuery.refetch()}
            isRetrying={submissionsQuery.isRefetching}
          />
        ) : (
          <div className="space-y-3">
            {refreshFailed && (
              <QuickFormRequestNotice
                title="Refresh failed"
                description={
                  submissionsQuery.isFetchNextPageError
                    ? "Couldn't load another page. Submissions already on screen are unchanged."
                    : 'The latest refresh failed. These are the last loaded submissions.'
                }
                onRetry={() => void (submissionsQuery.isFetchNextPageError
                  ? submissionsQuery.fetchNextPage()
                  : submissionsQuery.refetch())}
                isRetrying={submissionsQuery.isFetchingNextPage || submissionsQuery.isRefetching}
              />
            )}
            {submissions.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title={!forms.length ? 'No forms yet' : filtered ? 'No matching submissions' : 'No submissions yet'}
                description={!forms.length
                  ? 'Select New Quick Form, then share its QR code to start collecting responses.'
                  : filtered
                    ? 'Choose another form or expand the date range to see more responses.'
                    : 'Share a quick form QR link to start collecting responses.'}
                className="border-0 bg-transparent"
              />
            ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground" data-testid="quick-form-ledger-count">
              Showing {submissions.length} of {totalCount} submissions
            </p>
            <div className="divide-y">
            {submissions.map((submission) => (
              <div
                key={submission.id}
                className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 text-sm md:grid-cols-[auto_minmax(0,1fr)_minmax(0,2fr)_auto] md:px-3"
                data-testid="quick-form-submission-row"
              >
                <span className="min-w-0 font-mono tabular-nums text-xs text-muted-foreground">
                  {formatDateTime(submission.submitted_at)}
                </span>
                <Badge variant="outline" className="col-start-1 min-w-0 max-w-full whitespace-normal wrap-anywhere md:col-start-auto">
                  {submission.form_snapshot?.name ?? 'Quick form'}
                </Badge>
                <span className="col-start-1 min-w-0 truncate text-muted-foreground md:col-start-auto">
                  {(submission.field_values ?? [])
                    .slice(0, 3)
                    .map((field) => `${field.label}: ${formatQuickFormValue(field.value)}`)
                    .join(', ')}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="col-start-2 row-span-3 row-start-1 size-10 md:col-start-4 md:row-span-1 md:row-start-1"
                  onClick={() => setViewing(submission)}
                  aria-label="View submission details"
                >
                  <Eye className="h-4 w-4" />
                </Button>
              </div>
            ))}
            </div>
            {submissionsQuery.hasNextPage && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void submissionsQuery.fetchNextPage()}
                disabled={submissionsQuery.isFetchingNextPage}
              >
                {submissionsQuery.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            )}
          </div>
            )}
          </div>
        )}
      </CardContent>

      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="max-h-[90dvh] min-w-0 max-w-lg grid-cols-1 overflow-y-auto wrap-anywhere">
          <DialogHeader>
            <DialogTitle className="pr-6 wrap-anywhere">{viewing?.form_snapshot?.name ?? 'Submission'}</DialogTitle>
            <DialogDescription>
              Submitted {viewing ? formatDateTime(viewing.submitted_at) : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            {(viewing?.field_values ?? []).map((field) => (
              <div key={field.field_id} className="grid min-w-0 grid-cols-2 gap-2 wrap-anywhere border-b py-1.5 last:border-b-0">
                <span className="font-medium">{field.label}</span>
                <span className="min-w-0 text-muted-foreground wrap-anywhere">
                  {formatQuickFormValue(field.value)}
                </span>
              </div>
            ))}
            {viewing?.client_context?.browser_timezone && (
              <div className="grid min-w-0 grid-cols-2 gap-2 wrap-anywhere border-b py-1.5">
                <span className="font-medium">Timezone</span>
                <span className="text-muted-foreground">
                  {viewing.client_context.browser_timezone}
                </span>
              </div>
            )}
            {viewing?.client_context?.gps && (
              <div className="grid min-w-0 grid-cols-2 gap-2 wrap-anywhere py-1.5">
                <span className="font-medium">GPS</span>
                <span className="text-muted-foreground">
                  {viewing.client_context.gps.latitude}, {viewing.client_context.gps.longitude}
                </span>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
