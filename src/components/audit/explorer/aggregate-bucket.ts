/**
 * Densified bucket aggregation for AuditTimelineHistogram.
 *
 * Mirrors `date_trunc(p_bucket, ...)` in the get_audit_log_timeline RPC and
 * pre-seeds zero buckets across the active range so the explorer histogram
 * includes partial boundary buckets and empty intervals.
 *
 * Lives in its own module so the component file can stay
 * `react-refresh/only-export-components` clean.
 */

import { formatInTimeZone } from 'date-fns-tz';
import {
  AuditAction,
  AuditLogTimelineBucket,
  AuditLogTimelineRow,
} from '@/types/audit';

/**
 * Bucket label patterns are formatted in UTC (see {@link formatBucketLabel})
 * so they line up with the UTC bucket boundaries set by `startOfBucketUtc` and
 * the `date_trunc(p_bucket, timestamptz)` running in PostgreSQL's UTC session
 * timezone. Formatting in local time would shift labels for non-UTC clients
 * — e.g. a UTC midnight bucket would render as the prior day in PT — and
 * decouple the rendered label from the bucket key used for click-to-narrow.
 */
export const BUCKET_LABEL_FORMAT: Record<AuditLogTimelineBucket, string> = {
  minute: 'HH:mm',
  hour: 'MMM d HH:mm',
  day: 'MMM d',
};

/**
 * Format a bucket boundary timestamp into the chart's x-axis label, pinned
 * to UTC so the label matches the UTC-aligned bucket key.
 */
export function formatBucketLabel(
  when: Date,
  bucket: AuditLogTimelineBucket
): string {
  return formatInTimeZone(when, 'UTC', BUCKET_LABEL_FORMAT[bucket]);
}

export const BUCKET_MS: Record<AuditLogTimelineBucket, number> = {
  minute: 60 * 1000,
  hour: 60 * 60 * 1000,
  day: 24 * 60 * 60 * 1000,
};

/**
 * Hard cap on the number of pre-seeded zero buckets we'll generate. Above
 * this, fall back to data-driven sparse aggregation so we don't try to
 * render thousands of bars (e.g. the `'all'` preset spans 1970 -> now).
 * 366 covers a full year of daily bars, comfortably wider than any rolling
 * preset and most custom ranges.
 */
export const MAX_DENSE_BUCKETS = 366;

export function isSparseRange(bucket: AuditLogTimelineBucket, dateFrom: string, dateTo: string) {
  const span = BUCKET_MS[bucket];
  const touched = Math.ceil(Date.parse(dateTo) / span) - Math.floor(Date.parse(dateFrom) / span);
  return touched > MAX_DENSE_BUCKETS;
}

export interface ChartRow {
  bucket: string;
  bucketLabel: string;
  total: number;
  INSERT: number;
  UPDATE: number;
  DELETE: number;
}

/**
 * Truncate a timestamp to the start of its UTC bucket — matches PostgreSQL
 * `date_trunc(p_bucket, timestamptz)` running in the default UTC session
 * timezone. Local-time helpers from date-fns would skew bucket boundaries
 * for non-UTC clients.
 */
export function startOfBucketUtc(
  bucket: AuditLogTimelineBucket,
  when: Date
): Date {
  const d = new Date(when.getTime());
  switch (bucket) {
    case 'minute':
      d.setUTCSeconds(0, 0);
      break;
    case 'hour':
      d.setUTCMinutes(0, 0, 0);
      break;
    case 'day':
      d.setUTCHours(0, 0, 0, 0);
      break;
  }
  return d;
}

function makeBlankRow(
  bucketIso: string,
  when: Date,
  bucket: AuditLogTimelineBucket
): ChartRow {
  return {
    bucket: bucketIso,
    bucketLabel: formatBucketLabel(when, bucket),
    total: 0,
    INSERT: 0,
    UPDATE: 0,
    DELETE: 0,
  };
}

/**
 * Build the chart's ordered row list. When `dateFrom` / `dateTo` are
 * provided, pre-seed every bucket in the range with zero counts. Falls back
 * to data-driven sparse aggregation for ranges that exceed the safety cap.
 */
export function aggregateByBucket(
  rows: AuditLogTimelineRow[],
  bucket: AuditLogTimelineBucket,
  dateFrom?: string,
  dateTo?: string
): ChartRow[] {
  const map = new Map<string, ChartRow>();

  if (dateFrom && dateTo) {
    const fromMs = startOfBucketUtc(bucket, new Date(dateFrom)).getTime();
    const span = BUCKET_MS[bucket];
    const toMs = Math.ceil(new Date(dateTo).getTime() / span) * span;
    if (Number.isFinite(fromMs) && Number.isFinite(toMs) && toMs > fromMs) {
      if (!isSparseRange(bucket, dateFrom, dateTo)) {
        for (let ms = fromMs; ms < toMs; ms += span) {
          const when = new Date(ms);
          const iso = when.toISOString();
          map.set(iso, makeBlankRow(iso, when, bucket));
        }
      }
    }
  }

  // Overlay actual counts. Normalize the row's bucket key via toISOString()
  // so PostgREST `+00:00` values match our pre-seeded `Z` keys.
  for (const row of rows) {
    const when = new Date(row.bucket);
    const validWhen = !Number.isNaN(when.getTime());
    const key = validWhen ? when.toISOString() : row.bucket;
    const existing =
      map.get(key) ?? makeBlankRow(key, validWhen ? when : new Date(), bucket);
    const action = row.action as AuditAction;
    existing[action] = (existing[action] ?? 0) + row.count;
    existing.total += row.count;
    map.set(key, existing);
  }

  const sorted = Array.from(map.values()).sort((a, b) => a.bucket.localeCompare(b.bucket));
  if (bucket === 'day' && sorted[0]?.bucket.slice(0, 4) !== sorted.at(-1)?.bucket.slice(0, 4)) {
    for (const row of sorted) row.bucketLabel += ', ' + row.bucket.slice(0, 4);
  }
  return sorted;
}
