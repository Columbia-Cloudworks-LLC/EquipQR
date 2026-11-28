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
