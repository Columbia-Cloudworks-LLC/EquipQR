import { jsPDF } from 'jspdf';
import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('review a new PDF without losing draft equipment @pr-evidence', async ({ gotoDashboard, page }) => {
  await gotoDashboard('/dashboard/equipment');
  const machines = ['a','b','c'].map((id,i)=>({
    id, name:'Excavator 0' + (i + 1), serial:'EX-00' + (i + 1),
    make:'Caterpillar', model:'320 GC', team:'North', teamId:'north',
  }));
  const guide = new jsPDF({ orientation:'landscape', format:'a5' });
  guide.setFillColor('#155e75').rect(0,0,210,34,'F');
  guide.setTextColor('#ffffff').setFontSize(20).text('Excavator service guide',12,21);
  guide.setFontSize(13).text('VERSION 2',168,20);
  guide.setTextColor('#132e44').setFontSize(17).text('Updated inspection checklist',12,52);
  guide.setFontSize(13).text('Record the machine serial number and hour meter reading.',12,66);
  const pdf = Buffer.from(guide.output('arraybuffer'));
  await page.route('**/storage/v1/object/**/revision-2.pdf*',route=>
    route.fulfill({ contentType:'application/pdf', body:pdf }));
  let version = 1;
  let submissions = 0;
  await page.route('**/rest/v1/rpc/equipment_manuals', route => {
    const { p_action: action, p_params: params } = route.request().postDataJSON();
    const revision = version + submissions;
    const catalogStamp = String(revision);
    if (action === 'inbox') return route.fulfill({ json:{ catalogStamp } });
    if (action === 'add_links') {
      expect(params).toEqual({ id:'guide', attach:['b'], expectedVersion:2, expectedExclusions:[] });
      submissions++;
      return route.fulfill({ json:'guide' });
    }
    expect(action).toBe('catalog');
    const document = { id:'guide', name:'Excavator service guide.pdf', category:'manual', driveId:null,
      revision, models:[], automatic:false, assignments:submissions ? {a:false,b:false} : {a:false},
      versions:Array.from({length:version},(_,i)=>({version:version-i,path:'revision-'+(version-i)+'.pdf',
        created:'2026-01-01',hash:null,size:pdf.length})) };
    return route.fulfill({ json:{ catalogStamp, machines, documents:[document] } });
  });
  await page.getByRole('button', { name:'Manual library' }).click();
  const library = page.getByRole('dialog', { name:'Manual library' });
  await library.getByRole('button', { name:'Manage', exact:true }).click();
  const editor = page.getByRole('dialog', { name:'Manage manual' });
  const machine = (serial:string) => editor.getByRole('checkbox', { name:new RegExp(serial) });
  const save = editor.getByRole('button', {name:'Save for 2 machines'});
  await editor.getByLabel('Search equipment').fill('EX-00');
  await machine('EX-002').check();
  await expect(save).toBeEnabled();
  version = 2;
  const review = editor.getByRole('button',{name:'Review new version'});
  await expect(review).toBeVisible({timeout:15000});
  await expect(save).toBeDisabled();
  await expect(review).toBeInViewport();
  await evidenceScreenshot(page,'01-review-required',{target:editor});
  await evidencePause(page,1200);
  await review.click();
  const confirm = editor.getByRole('button',{name:'I reviewed v2'});
  await expect(confirm).toBeEnabled({timeout:15000});
  await expect(editor.getByRole('region',{name:'Review manual v2'})).toBeFocused();
  await expect(editor.getByLabel('Page 1')).toBeInViewport();
  await expect(save).toBeDisabled();
  await evidenceScreenshot(page,'02-inspect-pdf',{target:editor});
  await evidencePause(page,1700);
  await confirm.click();
  await expect(editor.getByLabel('Search equipment')).toHaveValue('EX-00');
  await expect(machine('EX-001')).toBeChecked();
  await expect(machine('EX-002')).toBeChecked();
  await expect(machine('EX-003')).not.toBeChecked();
  await expect(save).toBeEnabled();
  expect(submissions).toBe(0);
  await evidenceScreenshot(page,'03-draft-preserved',{target:editor});
  await evidencePause(page,1000);
  await save.click();
  await expect(library.getByText(/v2 · 2 machines/)).toBeVisible();
  expect(submissions).toBe(1);
  await evidenceScreenshot(page,'04-saved',{target:library});
  await evidencePause(page,1000);
});
