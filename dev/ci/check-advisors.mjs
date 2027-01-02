// Read the two hosted Advisor reports. Never print object details, request
// headers or error bodies. A missing report cannot certify a release.
import review from './reviewed-unused-indexes.json' with { type: 'json' };
import { runAsCliEntry } from '../lib/scriptRuntime.mjs';

export function countFindings(report) {
  if (!Array.isArray(report?.lints)) throw new Error('Missing advisor report.');
  return report.lints.reduce((total, lint) => {
    // Some API versions group findings. Do not use a truncated sample as the total.
    const count = lint?.count ?? 1;
    if (!Number.isSafeInteger(count) || count < 1 || typeof lint?.name !== 'string') {
      throw new Error('Invalid advisor response.');
    }
    return total + count;
  }, 0);
}

// Only the named preview indexes were reviewed. A partial group, unknown
// format or duplicate entry must never reduce the number of blocking notices.
export function reviewedUnusedIndexes(report, projectRef, now = Date.now()) {
  const start = Date.parse(review.reviewedAt);
  const end = Date.parse(review.expiresAt);
  if (projectRef !== review.projectRef || !(start <= now && now < end)) return 0;

  const accepted = new Set();
  for (const lint of report.lints) {
    if (lint.name !== 'unused_index' || lint.level !== 'INFO') continue;
    const notices = lint.findings === undefined ? [lint] : lint.findings;
    if (!Array.isArray(notices) || notices.length !== (lint.count ?? 1)) continue;

    for (const item of notices) {
      if (typeof item?.detail !== 'string' || item.metadata?.type !== 'table') continue;
      if (item.level !== undefined && item.level !== 'INFO') continue;
      if (item.name !== undefined && item.name !== 'unused_index') continue;
      // The API may escape the Markdown backticks in individual notices.
      const match = /^Index `([a-z0-9_]+)` on table `([a-z0-9_]+)\.([a-z0-9_]+)` has not been used\.?$/
        .exec(item.detail.replaceAll('\\`', '`'));
      if (!match || item.metadata.schema !== match[2] || item.metadata.name !== match[3]) continue;
      const key = [match[2], match[3], match[1]].join('.');
      if (Object.hasOwn(review.indexes, key) && review.indexes[key]) accepted.add(key);
    }
  }
  return accepted.size;
}

export async function checkAdvisors({ env = process.env, fetchImpl = fetch, now = Date.now() } = {}) {
  const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = env;
  if (!token || !/^[a-z0-9]{20}$/.test(ref ?? '')) {
    throw new Error('A management token and project reference are required.');
  }

  const totals = { reviewed: 0 };
  for (const type of ['security', 'performance']) {
    const response = await fetchImpl(`https://api.supabase.com/v1/projects/${ref}/advisors/${type}`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`Cannot read ${type} report (HTTP ${response.status}).`);
    const report = await response.json().catch(() => null);
    totals[type] = countFindings(report);
    if (type === 'performance') totals.reviewed = reviewedUnusedIndexes(report, ref, now);
  }
  return totals;
}

async function run() {
  const { security, performance, reviewed } = await checkAdvisors();
  console.log(`Supabase advisors including INFO — security ${security}, performance ${performance}`);
  if (reviewed) {
    console.log('Reviewed preview unused indexes: ' + reviewed + ' until ' + review.expiresAt);
  }
  return security === 0 && performance === reviewed ? 0 : 1;
}

runAsCliEntry(import.meta.url, run, 'supabase-advisors');
