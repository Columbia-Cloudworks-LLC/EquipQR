# Local Finished Paperwork invoice rehearsal

Use synthetic data only. The runner exercises the actual Edge handler, local Auth, Vault, database permissions, inventory transaction and invoice receipt. A process-local QuickBooks simulator replaces accounting traffic. A successful rehearsal still needs verification against an authorized Intuit sandbox before release.

1. Prepare a disposable Supabase project under `.audit/replay` with the branch migrations, project ID `eqr-paperwork-87027d30` and API `http://127.0.0.1:58941`. Use the local Docker context, the repository's Supabase CLI and cached Deno dependencies.
2. Seed a fixture organization, employee and enabled team. Link the team to an active customer named `EquipQR Preview Sandbox QA` with QuickBooks customer ID `101`. Set its QuickBooks display name to the same value. Grant the employee access to the team, invoice creation, and any equipment and stock actions being tested.
3. From the repository root, run `node dev/paperwork/run-edge.mjs <organization-uuid> QA-26B`. This adds inert credentials for simulated realm `991` when absent. The training customer is exempt. Omit the final reference to disable the lost-reply scenario.
4. In a local development proxy, forward `/functions/v1/quickbooks-export-invoice` to `http://127.0.0.1:58945` with the same path and bearer header. Point other Supabase requests at the local project. Sign in normally and review the paper. Confirm that the company is labeled **EquipQR Training (simulated)**.
5. Confirm QA-26B once, then check the original request. The simulator records the invoice and drops its first reply. `GET http://127.0.0.1:58945/stats` shows one invoice attempt and a separate read. Confirm the slip has one set of stock movements, a matching receipt and no duplicate invoice.

The runner allows sockets only on the two local ports. It has no deployment hook. Its invoice list is in memory and available at the local stats URL, so keep it running through recovery and stop it with Ctrl+C after rehearsal. Use a fresh fixture for each run.

For a focused test without a database or provider, run

```sh
deno test --config supabase/functions/deno.json --node-modules-dir=none \
  --allow-env --allow-read --deny-net \
  supabase/functions/quickbooks-export-invoice/qbo-paperwork.deno.test.ts
```
