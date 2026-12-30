import { expect, test } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('distinguishes a duplicate from a possible renewal @pr-evidence', async ({ gotoDashboard, page }) => {
  const shop = { subject: 'shop', subjectId: 'shop', name: 'Apex Construction' };
  const policy = {
    ...shop, subjectName: shop.name, kind: 'liability', title: 'Liability insurance',
    id: 'policy', driveId: 'policy-file', version: 1, revision: 1, linked: [], archived: false,
    assignedTo: 'owner', assignedName: 'Alex Apex', purpose: null, decision: null, flagged: false,
    validFrom: null, expiresOn: null, reviewOn: null, neededBy: null,
  };
  const saved = 'a'.repeat(64);
  const item = { parent: 'folder', path: '', mime: 'application/pdf', size: 1024 };
  // Use synthetic folder data so the local demo needs no external Drive account.
  await page.route('**/rest/v1/rpc/private_evidence*', route => {
    const { p_action } = route.request().postDataJSON();
    if (p_action === 'inbox') return route.fulfill({ json: {
      name: 'Insurance', folder: 'folder', items: [
        { ...item, id: policy.driveId, name: 'Apex Construction - Liability 2027.pdf', hash: saved },
        { ...item, id: 'renewal', name: 'Apex Construction - Liability 2028.pdf', hash: 'b'.repeat(64) },
      ],
    } });
    if (p_action === 'list') return route.fulfill({ json: {
      owner: true, context: null, reviewers: [], documents: [policy],
    } });
    if (p_action === 'catalog') return route.fulfill({ json: {
      records: [{ ...shop, serial: null, lender: null }], hashes: [saved],
    } });
    return route.continue();
  });
  await gotoDashboard('/dashboard/private-evidence');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Drive inbox').click();
  await button('Review 2 files').click();
  const duplicate = page.getByText('Duplicates', { exact: true });
  const renewal = page.getByText('Existing records · Possible renewal', { exact: true });
  await expect(duplicate).toBeVisible();
  await expect(renewal).toBeVisible();
  await evidencePause(page, 900);
  await evidenceScreenshot(page, '01-duplicate-and-renewal', { target: renewal });
  await button('Duplicates 1').click();
  await expect(page.getByText(/Possible renewal/)).toHaveCount(0);
  await evidencePause(page, 900);
  await evidenceScreenshot(page, '02-duplicate-only', { target: duplicate });
});
