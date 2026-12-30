import { expect, test } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('keep a custom title or follow a renamed Drive file @pr-evidence', async ({ gotoDashboard, page }) => {
  // Local presentation fixture. The scan and authenticated writes are exercised in pgTAP.
  const filename = 'Apex_Liability_2028.pdf';
  const suggested = 'Apex Liability 2028';
  const custom = 'Office insurance binder';
  const reviewer = { id: 'owner', name: 'Alex Apex', owner: true };
  const doc = {
    id: 'policy', subject: 'shop', subjectId: 'shop', subjectName: 'Apex Construction', kind: 'liability',
    title: suggested, followDriveTitle: true, driveId: 'policy-file', driveFolder: 'apex-folder',
    driveHash: 'a'.repeat(64), revision: 1, version: 1, linked: [], archived: false, flagged: false,
    assignedTo: reviewer.id, assignedName: reviewer.name, purpose: null, decision: null, reviewOn: null,
    validFrom: '2028-01-01', expiresOn: '2028-12-31', neededBy: null, events: [], uses: [],
  };
  const file = { mime: 'application/pdf', size: 2048, hash: doc.driveHash };
  const details = () => ({ ...doc, versions: [{
    id: 'first', version: 1, contentType: file.mime, bytes: file.size, sha256: file.hash,
    uploadedBy: reviewer.name, uploadedAt: '2026-12-30T12:00:00Z', terms: null, decision: null,
    validFrom: doc.validFrom, expiresOn: doc.expiresOn, reviewOn: null,
  }] });
  await page.route('**/rest/v1/rpc/private_evidence*', route => {
    const { p_action, p_params } = route.request().postDataJSON();
    if (p_action === 'inbox') return route.fulfill({ json: {
      name: 'Insurance', folder: doc.driveFolder, checked: '2026-12-30T15:00:00Z',
      items: [{ ...file, parent: doc.driveFolder, path: '', id: doc.driveId, name: filename }],
    } });
    if (p_action === 'list') return route.fulfill({ json: {
      owner: true, context: null, reviewers: [reviewer], documents: [doc],
    } });
    if (p_action === 'rename') {
      expect(p_params.revision).toBe(doc.revision);
      doc.followDriveTitle = p_params.followDriveTitle;
      doc.title = doc.followDriveTitle ? suggested : p_params.title;
      doc.revision++;
    }
    if (p_action === 'details' || p_action === 'rename') return route.fulfill({ json: details() });
    return route.continue();
  });
  await gotoDashboard('/dashboard/private-evidence');
  const edit = page.getByRole('button', { name: 'Edit title' });
  const save = page.getByRole('button', { name: 'Save title' });
  const follow = page.getByRole('checkbox', { name: 'Follow Drive filename' });
  const input = page.getByRole('textbox', { name: 'Title', exact: true });
  await page.getByText(suggested, { exact: true }).click();
  await edit.click();
  await expect(follow).toBeChecked();
  await input.fill(custom);
  await expect(follow).not.toBeChecked();
  await evidencePause(page, 750);
  await evidenceScreenshot(page, '01-custom-title', { target: save });
  await save.click();
  await expect(page.getByRole('heading', { name: custom })).toBeVisible();
  await evidencePause(page, 800);
  await edit.click();
  await follow.check();
  await expect(input).toHaveValue(suggested);
  await evidencePause(page, 750);
  await evidenceScreenshot(page, '02-follow-filename', { target: save });
  await save.click();
  const title = page.getByRole('heading', { name: suggested });
  await expect(title).toBeVisible();
  await expect(page.getByRole('heading', { name: 'File versions (1)' })).toBeVisible();
  await evidencePause(page, 1150);
  await evidenceScreenshot(page, '03-original-document', { target: title });
});
