import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('an open manual combines peer assignments with the local selection @pr-evidence', async ({ gotoDashboard, page }) => {
  await gotoDashboard('/dashboard/equipment');
  const machines = ['a', 'b', 'c'].map((id, i) => ({
    id, name:'Excavator 0' + (i + 1), serial:'EX-00' + (i + 1),
    make:'Caterpillar', model:'320 GC', team:'North', teamId:'north',
  }));
  const assignments: Record<string, boolean> = { a:false };
  let submissions = 0;
  // Simulate a peer attaching C after this editor has selected B.
  await page.route('**/rest/v1/rpc/equipment_manuals', route => {
    const { p_action: action, p_params: params } = route.request().postDataJSON();
    const revision = Object.keys(assignments).length;
    const catalogStamp = String(revision);
    if (action === 'inbox') return route.fulfill({ json:{ catalogStamp } });
    if (action === 'add_links') {
      expect(params).toEqual({ id:'guide', attach:['b'], expectedVersion:1, expectedExclusions:[] });
      submissions++;
      assignments.b = false;
      return route.fulfill({ json:'guide' });
    }
    expect(action).toBe('catalog');
    const document = { id:'guide', name:'Excavator service guide.pdf', category:'manual', driveId:null,
      revision, models:[], automatic:false, assignments,
      versions:[{ version:1, path:'guide.pdf', created:'2026-01-01', hash:null, size:143360 }] };
    return route.fulfill({ json:{ catalogStamp, machines, documents:[document] } });
  });
  await page.getByRole('button', { name:'Manual library' }).click();
  const library = page.getByRole('dialog', { name:'Manual library' });
  await library.getByRole('button', { name:'Manage', exact:true }).click();
  const editor = page.getByRole('dialog', { name:'Manage manual' });
  const machine = (serial:string) => editor.getByRole('checkbox', { name:new RegExp(serial) });
  await machine('EX-002').check();
  await expect(editor.getByText(/1 currently attached/)).toBeVisible();
  await expect(editor.getByText('2 selected')).toBeVisible();
  await evidenceScreenshot(page, '01-local-selection', { target:editor });
  await evidencePause(page, 900);
  assignments.c = false;
  await expect(editor.getByText(/2 currently attached/)).toBeVisible({ timeout:15000 });
  await expect(editor.getByText('3 selected')).toBeVisible();
  for (const serial of ['EX-001', 'EX-002', 'EX-003']) await expect(machine(serial)).toBeChecked();
  await evidenceScreenshot(page, '02-peer-added-machine', { target:editor });
  await evidencePause(page, 1500);
  await editor.getByRole('button', { name:'Save for 3 machines' }).click();
  await expect(library.getByText(/v1 · 3 machines/)).toBeVisible();
  expect(submissions).toBe(1);
  await evidenceScreenshot(page, '03-one-manual-three-machines', { target:library });
  await evidencePause(page, 1300);
});
