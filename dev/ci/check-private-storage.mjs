// Run against a disposable local Supabase stack with the CLI in PATH.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

// dev/linux/stack.mjs starts its own project under this runtime directory.
// An isolated test fixture can pass a different local workdir explicitly.
const workdir = process.argv[2] ?? 'tmp/linux-stack/runtime';
const status = execFileSync('supabase', ['status', '--workdir', workdir, '-o', 'env'], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
});
const env = Object.fromEntries([...status.matchAll(/^(\w+)="([^"]*)"$/gm)].map(m => [m[1], m[2]]));
assert.match(env.API_URL, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
const local = key => createClient(env.API_URL, key, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }) },
});
const admin = local(env.SERVICE_ROLE_KEY);
const org = randomUUID(), other = randomUUID(), team = randomUUID(), foreignTeam = randomUUID();
const ok = async promise => {
  const { data, error } = await promise;
  if (error) throw new Error('Local Storage fixture failure ' + (error.code ?? error.status ?? '') + ' ' + error.message);
  return data;
};
const login = { email: randomUUID() + '@example.test', password: randomUUID() };
const actor = (await ok(admin.auth.admin.createUser({ ...login, email_confirm: true }))).user.id;
const path = org + '/' + team;
const first = path + '/image.png', second = path + '/renamed.png';
const mixed = org + '/' + foreignTeam + '/image.png', outside = other + '/' + foreignTeam + '/image.png';
const image = new Blob([Uint8Array.of(1, 2, 3)], { type: 'image/png' });
const denied = async promise => assert.ok((await promise).error, 'Expected Storage to deny this operation');
try {
  await ok(admin.from('organizations').insert([{ id: org, name: 'Fixture A' }, { id: other, name: 'Fixture B' }]));
  await ok(admin.from('organization_members').insert({
    user_id: actor, organization_id: org, role: 'owner', status: 'active',
  }));
  await ok(admin.from('teams').insert([
    { id: team, organization_id: org, name: 'Team A' },
    { id: foreignTeam, organization_id: other, name: 'Team B' },
  ]));
  const user = local(env.ANON_KEY);
  await ok(user.auth.signInWithPassword(login));
  const files = user.storage.from('team-images');
  await ok(files.upload(first, image));
  await denied(files.upload(mixed, image));
  await denied(files.upload(outside, image));
  assert.equal((await ok(files.list(path))).length, 1);
  assert.equal((await ok(files.download(first))).size, image.size);
  await ok(files.createSignedUrl(first, 60));
  await ok(files.update(first, image));
  await denied(files.move(first, mixed));
  await ok(files.move(first, second));
  await ok(files.upload(first, image));
  assert.equal((await ok(files.remove([first]))).length, 1);
  await ok(admin.from('organization_members').delete().eq('organization_id', org).eq('user_id', actor));
  assert.equal((await ok(files.list(path))).length, 0);
  await denied(files.download(second));
  await denied(files.createSignedUrl(second, 60));
  await denied(files.update(second, image));
  await denied(files.move(second, first));
  const removal = await files.remove([second]);
  assert.ok(removal.error || removal.data.length === 0);
  assert.equal((await ok(admin.storage.from('team-images').download(second))).size, image.size);
  console.log('Local Storage operations and live revocation passed');
} finally {
  await admin.storage.from('team-images').remove([first, second, mixed, outside]);
  await admin.from('organizations').delete().in('id', [org, other]);
  await admin.auth.admin.deleteUser(actor);
}
