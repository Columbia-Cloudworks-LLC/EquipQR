# EquipQR agent guidelines

EquipQR is a multi-tenant fleet maintenance application for equipment QR tracking, work orders, preventative maintenance, inventory, and field teams.

The application uses the following stack and domains:

- **Frontend:** React 19, TypeScript (strict), Vite SPA, TanStack Query, Tailwind CSS.
- **Backend:** Supabase (PostgreSQL with Row Level Security, Auth, Storage) and Supabase Edge Functions (Deno).
- **Integrations:** QuickBooks Online API, Google Workspace API.
- **Live Domains:** App: [equipqr.app](https://equipqr.app) | Preview: [preview.equipqr.app](https://preview.equipqr.app) | Repository: [github.equipqr.app](https://github.equipqr.app)

---

## 1. Operating rules for antigravity

Follow these operating rules:

1. **Canonical Development Environment:**
   All tooling, Node.js scripts, and git operations run inside Ubuntu WSL2:
   `/home/viralarchitect/projects/EquipQR`
   The Windows launcher is `dev/equipqr.bat` (`start`, `stop`, `status`, `reset`).
   The Linux lifecycle script is `bash dev/linux/dev.sh start|stop|status|reset|restart`.

2. **Deterministic Quality Gates:**
   - **Zero `as unknown as` or `as any`:** Never bypass TypeScript typing. Inherit generated schema types from `src/integrations/supabase/types.ts` (`Tables<'table_name'>`).
   - **Strict TypeScript Compliance:** Code changes must be clean under `npm run type-check` (checks `tsconfig.app.json` and `tsconfig.node.json`; a bare `npx tsc --noEmit` checks nothing because the root config only holds references).
   - **Strict Linter Compliance:** Must pass `npm run lint:all`.
   - **Test Integrity:** Relevant unit and component tests (`npm test`) must pass before concluding tasks.
   - **Documentation Style:** Documentation changes must pass `npm run lint:prose` and follow the documentation style guide, including one document type per page.

3. **Security & Authorization Boundaries:**
   - Always enforce tenant isolation via `organization_id` filters and PostgreSQL Row Level Security (RLS).
   - In Supabase Edge Functions, default to `createUserSupabaseClient(req)` + `requireUser(req, supabase)`.
   - Never use `createAdminSupabaseClient()` (service-role key) in public endpoints (`verify_jwt = false`) without documented token-scoped verification.

4. **No Unrequested Refactoring:**
   - Touch only the files and systems explicitly requested.
   - Do not refactor adjacent modules, rewrite working patterns, or add unneeded dependencies.

### Sign in to seeded preview accounts

For testing on [stable preview](https://preview.equipqr.app), the maintainer authorizes agents to sign in independently as any of the 11 test accounts below. Use a fresh one-time link for each test session. Do not ask the maintainer to sign in or share a password.

Match the exact email against both this list and `QUICK_LOGIN_PERSONAS` in the [seed definitions](./dev/cloud-agent/seed-quick-login.mjs). Read the definitions without running the seed command.

```text
Alex Apex            owner@apex.test
Amanda Admin         admin@apex.test
Tom Technician       tech@apex.test
Vera Viewer          viewer@apex.test
Marcus Metro         owner@metro.test
Mike Mechanic        tech@metro.test
Victor Valley        owner@valley.test
Irene Industrial     owner@industrial.test
Multi Org User       multi@equipqr.test
Fresh Start Owner    owner@freshstart.test
E2E Pending Invitee  e2e.invitee.pending@apex.test
```

#### Verify the target and account

Confirm that the [preview sign-in page](https://preview.equipqr.app/auth) uses `https://uzvtxxvgjzstndbyrwxg.supabase.co`. Inspect the public `assets/client-*.js` chunk referenced by the app entry bundle. Report only whether the URL matches. Never use production, another deployment or a personal account.

[Supabase link generation](https://supabase.com/docs/reference/javascript/auth-admin-generatelink) can create missing accounts. First use the Supabase connector on that preview project to select only `id` and `email` from `auth.users` for the exact requested addresses. Require one confirmed, active account per address. Use the live IDs because seed IDs can differ. Stop on a missing account or any mismatch.

#### Start a temporary session

From the checkout, run `source dev/linux/env.sh` and use a temporary local Node.js script with `@supabase/supabase-js` and `@playwright/test`. Use the authenticated 1Password CLI for local testing only. Capture [`op read`](https://developer.1password.com/docs/cli/reference/commands/read/) output in memory with `spawnSync` and piped output. Use `op.exe` from Ubuntu on Windows.

Read `op://EquipQR Agents/edge-env-preview-secrets/SUPABASE_URL` and require the same preview URL as the deployed client. Then read the `SUPABASE_SERVICE_ROLE_KEY` field from that item. Require the token claims `ref=uzvtxxvgjzstndbyrwxg` and `role=service_role` before use.

Keep the key in the Node.js process. Create the admin client only for link generation and session cleanup. Import `createClient` from `@supabase/supabase-js` and use the verified email and URL.

```js
const redirectTo = 'https://preview.equipqr.app/auth'
const admin = createClient(previewUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
}).auth.admin
const { data, error } = await admin.generateLink({ type: 'magiclink', email, options: { redirectTo } })
```

Stop on error or if `data.user` differs from the verified ID or email. Require `data.properties.action_link` to target the preview project's `/auth/v1/verify` with `type=magiclink` and the exact `redirect_to` above. Fetch the link once with `redirect: 'manual'`. Check the response's `Location` origin and path against `redirectTo`.

Use a fresh Playwright browser context per account. Watch for the preview project's `GET /auth/v1/user` response before you navigate. Pass the full validated `Location`, including its fragment, to `page.goto()`.

#### Verify and close the session

Require a successful response with the verified ID and email. Check the dashboard and selected organization before testing. For Tom's work orders, select **Apex Construction Company**. Use only the signed-in account's permissions.

In `finally`, close the isolated context and call [`admin.signOut(accessToken, 'local')`](https://supabase.com/docs/reference/javascript/auth-admin-signout) with that session's `access_token` from the redirect fragment. Check for errors. Global sign-out ends other sessions.

Keep credentials, sign-in links, tokens and browser state out of logs, chat, files, traces and screenshots. Redact navigation errors. Never reset passwords, send email or change permissions to sign in. If access fails, report the exact missing capability without sharing secrets.

---

## 2. Core documentation & references

The following pages hold the authoritative guidance for each topic:

| Topic | Reference Document |
| :--- | :--- |
| Documentation Map | [docs/README.md](docs/README.md) |
| Git Branching & Deploy Train | [docs/operations/concepts/git-and-deploy.md](./docs/operations/concepts/git-and-deploy.md) |
| Secrets & Access Tiers | [docs/operations/reference/agent-secrets-and-access.md](./docs/operations/reference/agent-secrets-and-access.md) |
| Linux & WSL2 Setup | [docs/engineering/how-to/set-up-linux-development.md](./docs/engineering/how-to/set-up-linux-development.md) |
| Database Migrations | [docs/engineering/how-to/write-database-migrations.md](./docs/engineering/how-to/write-database-migrations.md) |
| Edge Function Auth Patterns | [docs/engineering/concepts/edge-function-auth-patterns.md](./docs/engineering/concepts/edge-function-auth-patterns.md) |
| Permissions & RBAC | [docs/product/reference/permissions.md](./docs/product/reference/permissions.md) |
| Testing Guidelines | [docs/engineering/reference/testing-guidelines.md](./docs/engineering/reference/testing-guidelines.md) |
| Documentation Style Guide | [docs/engineering/reference/documentation-style-guide.md](./docs/engineering/reference/documentation-style-guide.md) |
| Verification Gate Skill | [.agents/skills/verify-gate/SKILL.md](.agents/skills/verify-gate/SKILL.md) |
| Code Review Skill | [.agents/skills/code-review/SKILL.md](.agents/skills/code-review/SKILL.md) |
| Edge Functions Skill | [.agents/skills/edge-functions/SKILL.md](.agents/skills/edge-functions/SKILL.md) |
| Git & Deploy Skill | [.agents/skills/git-and-deploy/SKILL.md](.agents/skills/git-and-deploy/SKILL.md) |
