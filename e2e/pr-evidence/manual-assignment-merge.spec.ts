import { createHash } from 'node:crypto';
import { jsPDF } from 'jspdf';
import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('concurrent Drive approvals keep selections and update the open count @pr-evidence', async ({ gotoDashboard, page }) => {
  await gotoDashboard('/dashboard/equipment');
  // Simulate the other admin and the Drive download on the local stack.
  const pdf = new jsPDF();
  pdf.text('Excavator service guide', 15, 25);
  const body = Buffer.from(pdf.output('arraybuffer'));
  const hash = createHash('sha256').update(body).digest('hex');
  const item = { id: 'excavator_source', name: 'Excavator service guide.pdf', path: '', parent: 'demo_folder',
    mime: 'application/pdf', size: body.length, hash };
  const machines = ['a', 'b', 'c', 'd'].map((id, index) => ({
    id, name: 'Excavator 0' + (index + 1), serial: 'EX-00' + (index + 1),
    make: 'Caterpillar', model: '320 GC', team: 'North', teamId: 'north',
  }));
  let revision = 0;
  let submissions = 0;
  await page.route('**/functions/v1/private-document-drive', route => route.fulfill({ contentType:item.mime, body }));
  await page.route('**/storage/v1/object/equipment-manuals/**', route => route.fulfill({ json:{} }));
  await page.route('**/storage/v1/object/equipment-manuals', route => route.fulfill({ json:[] }));
  await page.route('**/rest/v1/rpc/equipment_manuals', route => {
    const { p_action: action, p_params: params } = route.request().postDataJSON();
    const catalogStamp = String(revision);
    if (action === 'inbox') return route.fulfill({ json:{ catalogStamp, folder:item.parent,
      name:'Service manuals', items:params.statusOnly ? [] : [item] } });
    if (action === 'create') {
      expect(params).toMatchObject({ driveId:item.id, hash, attach:['b', 'c'], mergeAssignments:true });
      submissions++;
      revision = 1;
      return route.fulfill({ json:{ alreadyApproved:'guide', added:1 } });
    }
    expect(action).toBe('catalog');
    const document = { id:'guide', name:item.name, category:'manual', driveId:item.id, revision, models:[], automatic:false,
      versions:[{ version:1, path:'guide.pdf', created:'2026-01-01', hash, size:body.length }],
      assignments:revision === 1 ? { a:false, b:false, c:false } : { a:false, b:false, c:false, d:false } };
    return route.fulfill({ json:{ catalogStamp, machines, documents:revision ? [document] : [] } });
  });
  await page.getByRole('button', { name:'Manual library' }).click();
  const library = page.getByRole('dialog', { name:'Manual library' });
  const click = (name:string) => library.getByRole('button', { name, exact:true }).click();
  await click('Drive folder');
  await click('Review 1 file');
  await click('Choose equipment');
  for (const serial of ['EX-002', 'EX-003']) await library.getByRole('checkbox', { name:new RegExp(serial) }).check();
  await evidenceScreenshot(page, '01-approval-selection', { target:library });
  await evidencePause(page, 900);
  await click('Attach to 2 machines');
  await expect(library.getByText('Already approved by another admin')).toBeVisible();
  await expect(library.getByText('Attached to 1 machine on the existing copy.')).toBeVisible();
  await expect(library.getByRole('button', { name:/Attach to/ })).toHaveCount(0);
  await evidenceScreenshot(page, '02-added-to-existing-copy', { target:library });
  await evidencePause(page, 1500);
  await click('Done');
  await click('Library');
  await library.getByLabel('Search manual library').fill('Excavator');
  await expect(library.getByText(/v1 · 3 machines/)).toBeVisible();
  await evidenceScreenshot(page, '03-three-machines', { target:library });
  revision++;
  await expect(library.getByText(/v1 · 4 machines/)).toBeVisible({ timeout:15000 });
  await expect(library.getByLabel('Search manual library')).toHaveValue('Excavator');
  expect(submissions).toBe(1);
  await evidenceScreenshot(page, '04-count-updated-in-place', { target:library });
  await evidencePause(page, 1400);
});
