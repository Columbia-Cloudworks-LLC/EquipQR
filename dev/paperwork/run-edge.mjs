// Run only against the disposable replay project after seeding its fixture org.
// node dev/paperwork/run-edge.mjs <fixture-organization-uuid> [lose-first-reply-for-reference]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const project = 'eqr-paperwork-87027d30';
const gateway = 'http://127.0.0.1:58941';
const [org, lostReference = ''] = process.argv.slice(2);
if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(org ?? '')) {
  throw new Error('Provide the fixture organization UUID.');
}
const workdir = '.audit/replay';
const config = readFileSync(`${workdir}/supabase/config.toml`, 'utf8');
if (config.match(/^project_id\s*=\s*"([^"]+)"/m)?.[1] !== project) {
  throw new Error('Expected the disposable paperwork project.');
}
const env = execFileSync('node_modules/.bin/supabase', ['status', '--workdir', workdir, '-o', 'env'], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
});
function key(name) {
  const value = env.match(new RegExp('^' + name + '="([^"]+)"', 'm'))?.[1];
  if (!value) throw new Error(`Missing local ${name}`);
  return value;
}
if (key('API_URL') !== gateway) throw new Error('Unexpected local API URL.');

// The local vault receives inert fixture strings. The checkout and actor
// authorization paths remain real. Never replace an existing connection.
const sql = `do $fixture$ begin
  if not exists (select from public.customers where organization_id='${org}'
    and quickbooks_customer_id='101' and name='EquipQR Preview Sandbox QA') then
    raise exception 'Expected synthetic customer missing';
  end if;
  if not exists (select from public.quickbooks_credentials where organization_id='${org}') then
    perform public.save_quickbooks_pair('${org}', '991', null, 'fixture-access', 'fixture-refresh',
      now()+interval '6 hours', now()+interval '1 day', 'com.intuit.quickbooks.accounting');
  elsif not exists (select from public.quickbooks_credentials
      where organization_id='${org}' and realm_id='991') then
    raise exception 'Fixture connection expected';
  end if;
end $fixture$;`;
execFileSync('docker', ['exec', `supabase_db_${project}`, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1',
  '-U', 'postgres', '-d', 'postgres', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });

execFileSync('deno', [
  'run', '--cached-only', '--config', 'supabase/functions/deno.json', '--node-modules-dir=none',
  '--allow-env', '--allow-read', '--allow-net=127.0.0.1:58941,127.0.0.1:58945',
  'dev/paperwork/mock-edge.ts', org, lostReference,
], {
  stdio: 'inherit', env: {
    PATH: process.env.PATH, HOME: process.env.HOME, SUPABASE_URL: gateway,
    SUPABASE_SERVICE_ROLE_KEY: key('SERVICE_ROLE_KEY'), SUPABASE_ANON_KEY: key('ANON_KEY'),
    INTUIT_CLIENT_ID: 'fixture', INTUIT_CLIENT_SECRET: 'fixture', QBO_USE_SANDBOX: 'true',
  },
});
