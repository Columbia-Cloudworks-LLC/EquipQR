import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// Gateway verification is an extra check. Each handler still owns its authorization decision.
const modes = {
  user: [
    'create-ticket', 'delete-account', 'dfy-provisioning', 'export-report',
    'export-work-orders-csv', 'export-work-orders-docx-download', 'export-work-orders-excel',
    'export-work-orders-to-google-docs', 'export-work-orders-to-google-sheets',
    'geocode-location', 'get-google-export-destination', 'google-workspace-sync-users',
    'import-equipment-csv', 'list-google-drive-destinations', 'manage-dsr-request',
    'manage-google-drive-destination-folder', 'places-autocomplete',
    'private-document-drive', 'private-evidence-file', 'public-google-maps-key',
    'quickbooks-connection', 'quickbooks-export-invoice', 'quickbooks-search-customers', 'record-terms-acceptance',
    'resolve-inventory-scan', 'send-invitation-email', 'set-google-export-destination',
    'support-access', 'upload-to-google-drive',
  ],
  worker: ['sync-private-drive', 'process-export-job', 'queue-worker', 'quickbooks-refresh-tokens',
    'quickbooks-sync-invoice-status', 'send-push-notification'],
  signed: ['ticket-delivery', 'github-issue-webhook', 'google-risc-receiver', 'quickbooks-webhook-receiver'],
  state: ['google-workspace-oauth-callback', 'quickbooks-oauth-callback'],
  token: ['operator-check-in', 'quick-form'],
  public: ['healthcheck', 'submit-privacy-request', 'verify-hcaptcha'],
  compatibility: ['check-subscription'],
};

test('all deployed entry points have an explicit authorization classification', () => {
  const entries = readdirSync('supabase/functions', { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('_')).map(entry => entry.name);
  assert.deepEqual(entries.sort(), Object.values(modes).flat().sort());
});

test('gateway JWT exceptions stay limited to reviewed endpoints', () => {
  const config = readFileSync('supabase/config.toml', 'utf8').replace(/#.*$/gm, '');
  const bypass = Array.from(config.matchAll(/\[functions\.([^\]]+)\][^\[]*?\bverify_jwt\s*=\s*false/g), m => m[1]);
  assert.deepEqual(bypass.sort(), [
    ...modes.signed, ...modes.state, ...modes.token, ...modes.public,
    'export-report', 'export-work-orders-excel', 'get-google-export-destination',
    'set-google-export-destination', 'list-google-drive-destinations',
    'manage-google-drive-destination-folder', 'export-work-orders-to-google-docs',
    'export-work-orders-csv', 'export-work-orders-docx-download', 'create-ticket',
    'manage-dsr-request', 'delete-account',
  ].sort());
});

test('Google file creators are included in Supabase branch deployments', () => {
  const config = readFileSync('supabase/config.toml', 'utf8').replace(/#.*$/gm, '');
  const sections = new Map(Array.from(config.matchAll(/^\[functions\.([^\]]+)\]([^\[]*)/gm), m => [m[1], m[2]]));
  for (const name of ['export-work-orders-to-google-sheets', 'upload-to-google-drive']) {
    const settings = sections.get(name) ?? '';
    assert.match(settings, /^verify_jwt\s*=\s*true\s*$/m, name);
    assert.doesNotMatch(settings, /^enabled\s*=\s*false\s*$/m, name);
  }
});
