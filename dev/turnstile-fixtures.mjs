// Used only by the intercepted CSP test. No external submissions or live keys.
export const formFixtures = {
  'quick-form': {
    revision: 'a'.repeat(64),
    captchaRequired: true,
    form: {
      id: 'test-form', name: 'Equipment report', organizationName: 'Test organization',
      description: null, collectLocation: false,
      fields: [{ id: 'note', label: 'Site note', inputType: 'text', required: true }],
    },
  },
  'operator-check-in': {
    revision: 'b'.repeat(64),
    captchaRequired: true,
    template: {
      id: 'test-template', name: 'Inspection',
      checklistItems: [{ id: 'brakes', title: 'Brakes', required: true, section: 'Checks' }],
      dataFields: [{ id: 'name', label: 'Your name', inputType: 'text', source: 'operator_input', required: true }],
    },
    equipmentPreviewFields: [], locationCollectionEnabled: false, complianceNotice: 'Test',
  },
};

// Simulate the documented widget lifecycle, including expiry and a fresh render after failure.
export const fixtureScript = `
  const widgetScript = document.currentScript;
  window.turnstile = {
    ready: callback => callback(),
    remove: () => {},
    reset: () => { document.documentElement.dataset.challengeReset = 'true'; },
    render: (container, options) => {
      container.dataset.fixtureSize = options.size;
      const widget = document.createElement('button');
      widget.type = 'button';
      widget.textContent = 'Verify ' + options.action;
      widget.onclick = () => options.callback('fixture-' + options.action);
      const expire = document.createElement('button');
      expire.type = 'button';
      expire.textContent = 'Expire ' + options.action;
      expire.onclick = () => options['expired-callback']();
      const reject = document.createElement('button');
      reject.type = 'button';
      reject.textContent = 'Reject ' + options.action;
      reject.onclick = () => options['error-callback']('fixture-error');
      container.replaceChildren(widget, expire, reject);
      return 'fixture';
    }
  };
  window[new URL(widgetScript.src).searchParams.get('onload')]?.();
`;

export async function fillFixture(page, action) {
  const button = name => page.getByRole('button', { name, exact: true });
  const email = 'qa@example.com';
  const password = 'TS-demo-Only-8!R3vJt#75';
  if (action === 'login') {
    await page.locator('#signin-email').fill(email);
    await page.locator('#signin-password').fill(password);
    return button('Sign In');
  }
  if (action === 'signup') {
    await page.locator('#signup-name').fill('Local Test');
    await page.locator('#signup-email').fill(email);
    await page.locator('#signup-organization').fill('Validation Robotics');
    await page.locator('input[type=password]').first().fill(password);
    await page.locator('input[type=password]').last().fill(password);
    await page.getByRole('checkbox').first().click();
    return button('Create Account & Organization');
  }
  if (action === 'privacy_request') {
    await page.locator('#fullName').fill('Local Test');
    await page.locator('#email').fill(email);
    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: /access my data/i }).click();
    return button('Submit Request');
  }
  if (action === 'operator_check_in') {
    await page.getByLabel(/your name/i).fill('Local Test');
    await button('Pass: Brakes').click();
    return button('Submit daily check-in');
  }
  await page.getByLabel(/site note/i).fill('Test');
  return button('Submit');
}
