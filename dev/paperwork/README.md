# Verify finished paperwork before handing over a stack

Use an isolated training organization and synthetic records for rehearsal. Deploy the paperwork migrations and both QuickBooks functions together. The local simulator covers the invoice flow. To verify the owner controls and accounting results, use the connected Intuit sandbox.

## Check each team's setup

Open **Finished paperwork** as an owner or administrator. Under **Before handing over the stack**, select a team and choose **Check QuickBooks**.

Verify the company, environment, customer ID, display name and tax status. Check the six sales categories. The defaults are Labor, Parts, Shop Supplies, Travel, Mileage and Fees. Each needs a unique active Service or NonInventory item with a tax setting.

Check the employee's team access, stock permission, billing permission, prices and count units. If a category needs attention, leave the saved paper on the desk and use the bookkeeper's instructions to correct the setup.

## Create one synthetic sandbox record

Only a signed-in, active organization owner with QuickBooks management rights can confirm a creation. The function checks the sandbox API host and the connected company again at confirmation.

Verify **Sandbox** and the company ID, then expand **Set up a sandbox record**.

Choose a missing service category and its tax setting, or enter a synthetic training customer with a US address and explicit tax status. Use a name such as `QA - Training Mill`. The service uses an existing active income account from Labor or Parts.

Choose **Review sandbox record**. Compare the name, tax status, company ID and address or income account. Choose **Create in sandbox** once.

Record the returned ID. Link a new customer to the intended team and run **Check QuickBooks** again. Look for active and inactive names in QuickBooks if setup reports a duplicate or an uncertain result.

For a saved job with recorded stock, reopen the same paper and retry billing. Check the before and after counts and the unsent invoice receipt. A tax-inclusive limit stays on hold when the final tax cannot be established in advance.

## Verify the tax source and original receipt

Use a separate synthetic positive-tax case with a known test rate and a mix of taxable and non-taxable items. Verify the taxable base, tax and gross independently. Follow the [Intuit US sales tax workflow](https://static.developer.intuit.com/output_html/qbo/docs/workflows/calculate-sales-tax/automated-sales-tax-for-us-locales.html) for the connected company.

Check sales tax in the team's QuickBooks readiness panel. For manual US sales tax, the billing customer needs an active taxable default group in QuickBooks. For automatic calculation, check the customer's US shipping address. Verify the displayed group or destination against the shop record. Set aside a slip if the destination differs. An invoice with a tax-inclusive approval limit stays on hold when QuickBooks must calculate the final tax after submission.

If QuickBooks returns zero tax on a positive taxable charge, keep the original claim. Ask the bookkeeper to inspect the existing document in the connected company. Match the document number, customer, dates and lines. Use **Check original request** after the correction. Never retry by creating another invoice.

For an invoice created before this check, inspect the warning on its receipt. A successful provider read reports the current verified total and tax alongside the original amounts. The balance can change after a payment. It cannot establish what tax was charged. Verify a corrected invoice in QuickBooks, then compare it with the next completed scheduled check in EquipQR. Confirm the same invoice number and stock history.

## Verify scheduled checks

Keep gateway JWT verification enabled on `quickbooks-export-invoice` and `quickbooks-sync-invoice-status`. In the same project's Vault, set `supabase_url` to the project origin and `paperwork_anon_key` to its legacy anonymous JWT. Keep credentials out of screenshots and logs.

The hourly scheduler sends the bearer with a single-use nonce that expires in two minutes. The gateway verifies the project JWT. The sync function checks its anonymous role and consumes the nonce atomically. Existing installations can use the service-role fallback when `paperwork_anon_key` is absent.

Check the desk after a scheduled run. A run with no reads updates the run time only. A confirmed read advances the last check even when the invoice remains unchanged. For a missing receipt, check the original request. Recovery reads QuickBooks by document number and verifies the original customer, dates, lines, tax and total. Recovery never creates a second invoice or stock movement.

## Rehearse a lost reply locally

Use synthetic data only. The runner exercises the actual Edge handler, local Auth, Vault, database permissions, inventory transaction and invoice receipt. A process-local QuickBooks simulator replaces accounting traffic. A successful rehearsal still needs verification against an authorized Intuit sandbox before release.

Prepare a disposable Supabase project under `.audit/replay` with the branch migrations, project ID `eqr-paperwork-87027d30` and API `http://127.0.0.1:58941`. Use the local Docker context, the repository's Supabase CLI and cached Deno dependencies.

Seed a fixture organization, employee and enabled team. Link the team to an active customer named `EquipQR Preview Sandbox QA` with QuickBooks customer ID `101`. Set its QuickBooks display name to the same value. Grant the employee access to the team, invoice creation, and any equipment and stock actions in the rehearsal.

From the repository root, run `node dev/paperwork/run-edge.mjs <organization-uuid> QA-26B`. This adds inert credentials for simulated realm `991` when absent. The training customer is exempt. Omit the final reference to disable the lost-reply scenario.

In a local development proxy, forward `/functions/v1/quickbooks-export-invoice` to `http://127.0.0.1:58945` with the same path and bearer header. Point other Supabase requests at the local project. Sign in normally and review the paper. Confirm the company name reads **EquipQR Training (simulated)**.

Confirm QA-26B once, then check the original request. The simulator records the invoice and drops its first reply. `GET http://127.0.0.1:58945/stats` shows one invoice attempt and a separate read. Confirm the slip has one set of stock movements, a matching receipt and no duplicate invoice.

The runner allows sockets only on the two local ports. The runner has no deployment hook. The simulator keeps its invoice list in memory at the local stats URL, so keep the simulator running through recovery and stop the runner with Ctrl+C after rehearsal. Use a fresh fixture for each run.

For a focused test without a database or provider, run

```sh
deno test --config supabase/functions/deno.json --node-modules-dir=none \
  --allow-env --allow-read --deny-net \
  supabase/functions/quickbooks-export-invoice/qbo-paperwork.deno.test.ts
```
