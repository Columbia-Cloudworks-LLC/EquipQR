// Run only against the disposable local stack described in README.md.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
const exec = promisify(execFile);
export const id = randomUUID;
export const ten = (f) => Promise.all(Array.from({ length: 10 }, (_, i) => f(i)));
export const settled = (f) => Promise.allSettled(Array.from({ length: 10 }, (_, i) => f(i)));
export async function db(statement) {
  try {
    const { stdout } = await exec('docker', ['exec', 'supabase_db_eqr-replay-99bd8a95',
      'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres', '-c', statement]);
    return stdout.trim();
  } catch (error) {
    throw new Error(error.stderr.trim());
  }
}
export function asUser(user, sql, headers = {}, role = 'authenticated') {
  return db(`SET role ${role}; SET request.jwt.claims='{"sub":"${user}","role":"${role}"}';
    SET request.headers='${JSON.stringify(headers)}'; ${sql}`);
}
export async function fixture() {
  const [owner, admin, other, org, team, equipment, job, part] = Array.from({length: 8}, () => id());
  await db(`insert into auth.users(id,email,role,aud,raw_user_meta_data)
    select u, u::text||'@example.test','authenticated','authenticated','{"name":"Replay test"}'
    from unnest(array['${owner}','${admin}','${other}']::uuid[]) u;
    insert into public.organizations(id,name) values ('${org}','Replay ${org}');
    insert into public.organization_members(organization_id,user_id,role,status)
    values ('${org}','${owner}','owner','active'), ('${org}','${admin}','admin','active');
    insert into public.teams(id,organization_id,name) values ('${team}','${org}','Test');
    insert into public.equipment(id,organization_id,team_id,name,manufacturer,model,serial_number,status,location,installation_date)
    values ('${equipment}','${org}','${team}','Lift','M','T','${equipment}','active','A',current_date);
    insert into public.work_orders(id,organization_id,equipment_id,title,description,created_by)
    values ('${job}','${org}','${equipment}','Repair','Inspect','${owner}');
    insert into public.inventory_items(id,organization_id,name,quantity_on_hand,created_by)
    values ('${part}','${org}','Part',50,'${owner}');`);
  return {owner, admin, other, org, team, equipment, job, part};
}
let failed = 0;
export async function check(label, fn) {
  try {
    await fn();
    console.log('PASS', label);
  } catch (error) {
    console.error('FAIL', label, '-', error.message);
    failed++;
    process.exitCode = 1;
  }
}
export function expect(actual, expected, label) {
  if (String(actual) !== String(expected)) throw Error(`${label}: expected ${expected}, received ${actual}`);
}
export function end() { console.log(`${failed} failed`); }
