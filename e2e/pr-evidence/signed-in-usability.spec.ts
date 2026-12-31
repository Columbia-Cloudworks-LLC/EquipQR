import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.describe('Signed-in usability @pr-evidence', () => {
  test('recover from an empty equipment search and set a due time', async ({
    page,
    gotoDashboard,
    assertHealthyShell,
  }) => {
    await gotoDashboard('/work-orders');
    await assertHealthyShell();
    await page.getByTestId('create-work-order-button').click();
    const create = page.getByRole('dialog', { name: /create work order/i });
    const selector = create.getByRole('button', { name: /select equipment/i });
    await expect(selector).toBeVisible();
    await selector.click();
    const picker = page.getByRole('dialog', { name: /choose equipment/i });
    const search = picker.getByRole('textbox', { name: /search equipment/i });
    await expect(picker.getByRole('button', { name: /^select /i }).first()).toBeVisible();
    await evidencePause(page, 450);
    await evidenceScreenshot(page, '01-choose-equipment', { target: search });

    await search.fill('unlisted-unit');
    await expect(picker.getByText(/no equipment found matching/i)).toBeVisible();
    const clear = picker.getByRole('button', { name: 'Clear equipment search' });
    await evidencePause(page, 650);
    await evidenceScreenshot(page, '02-clear-search', { target: clear });

    await clear.click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('');
    const choice = picker.getByRole('button', { name: /^select /i }).first();
    await evidencePause(page, 450);
    await choice.click();
    await expect(picker).toBeHidden();
    const serial = create.locator('#work-order-equipment-select').getByText(/^S\/N /);
    await expect(serial).toBeVisible();
    await expect.poll(() => serial.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await evidencePause(page, 550);
    await evidenceScreenshot(page, '03-selected-equipment', { target: serial });

    const addTime = create.getByRole('button', { name: /add time/i });
    await addTime.scrollIntoViewIfNeeded();
    await addTime.click();
    const minutes = create.getByRole('combobox', { name: 'Due minute' });
    await expect(minutes).toHaveText(/\d{2}/);
    await evidencePause(page, 550);
    await evidenceScreenshot(page, '04-due-time', { target: minutes });
    await evidencePause(page, 900);
  });
});
