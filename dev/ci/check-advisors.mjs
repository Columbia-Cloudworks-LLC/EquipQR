// Read the two hosted Advisor reports. Never print object details, request
// headers or error bodies. A missing report cannot certify a release.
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

export async function checkAdvisors({ env = process.env, fetchImpl = fetch } = {}) {
  const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = env;
  if (!token || !/^[a-z0-9]{20}$/.test(ref ?? '')) {
    throw new Error('A management token and project reference are required.');
  }

  const totals = {};
  for (const type of ['security', 'performance']) {
    const response = await fetchImpl(`https://api.supabase.com/v1/projects/${ref}/advisors/${type}`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`Cannot read ${type} report (HTTP ${response.status}).`);
    const report = await response.json().catch(() => null);
    totals[type] = countFindings(report);
  }
  return totals;
}

async function run() {
  const { security, performance } = await checkAdvisors();
  console.log(`Supabase advisors including INFO — security ${security}, performance ${performance}`);
  return security === 0 && performance === 0 ? 0 : 1;
}

runAsCliEntry(import.meta.url, run, 'supabase-advisors');
