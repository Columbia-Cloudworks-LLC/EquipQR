# Persistent Supabase branch for `preview.equipqr.app`

Stable preview uses a persistent Supabase branch with its own Auth and test data.
The production application uses a separate backend. Each PR that changes
`supabase/**` also gets a temporary branch for validation.

## Check deployed functions

When preview Edge sync runs, the workflow compares [active functions](https://supabase.com/docs/reference/api/v1-list-all-functions) with the checkout.
The workflow warns about extra deployments or missing entry points without calling or deleting functions.
A deployment in progress can cause a temporary difference. Check again after deployment.
Before retiring a function, confirm its owner, scheduled jobs, traffic and external callers, including webhooks.
A quiet day does not rule out infrequent use.

## Verify the deployed client

Before using seeded accounts, open `https://preview.equipqr.app/auth`. Follow
the app entry script to the public `assets/client-*.js` bundle and compare
its Supabase URL with the approved preview project in **Sign in to seeded
preview accounts** in the repository's `AGENTS.md`. Stop on a mismatch and
report only whether the project matches. Use the sign-in and session cleanup
steps in that section. A successful build alone cannot confirm the backend.

**Related docs:** [preview-architecture-migration](../../archive/preview-architecture-migration.md),
[supabase-branching](./supabase-branching.md),
[cloud-agent-ephemeral-stack](../../engineering/how-to/run-cloud-agent-ephemeral-stack.md),
[supabase-branch-secrets](../how-to/configure-supabase-branch-secrets.md).

---

## Context

After #1033, preview shared production Auth and data. Moving preview to its own
persistent branch isolated test accounts and removed the need for production
sign-ins during preview checks.

The review compared the following options:

| Option | Cost / risk profile |
|--------|----------------------|
| Keep preview on production Supabase | No extra branch spend, but preview sign-in and QA continue to touch production Auth and live data. Quick Login must stay disabled there. |
| Move preview to a persistent Supabase branch | Roughly **$9.80/mo** (`$0.01344/hr`) per [`preview-architecture-migration.md`](../../archive/preview-architecture-migration.md), but preview regains isolated Auth, dataless test rows, and preview-only Quick Login. |

Important constraints locked by Product:

- The target is a **persistent Supabase Database Branch**, not an ephemeral PR branch.
- The target is **not** a second paid Supabase project.
- Production remains `ymxkzronkhwxzcdcbnwq` / `https://supabase.equipqr.app`.
- Create the branch with **`with_data: false`**.
- Never copy production rows, including 3-A Equipment shop data, into the preview branch.

---

## Decision

The decision covers the following surfaces:

| Surface | Decision | Notes |
|---------|----------|-------|
| `preview.equipqr.app` backend | Create a **new persistent Supabase Database Branch** on the production project | Do **not** reuse retired branch `olsdirkvvfegvclbpgrg` as-is. |
| Branch data | Create with **`with_data: false`** | Never clone production rows. Never seed production. |
| Vercel Preview env for git `preview` | Point `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at the persistent branch | The stable hostname remains `https://preview.equipqr.app`. |
| Edge Function secrets | Set the `preview` variables `SUPABASE_PROJECT_REF=<branch ref>` and `SYNC_PREVIEW_EDGE=true`, then run *Sync deployment configuration* (`environment=preview`, `mode=apply`) | Set `PUBLIC_SITE_URL=https://preview.equipqr.app` in the `preview` environment first. The sync refuses the production project. |
| Preview Auth | Seed preview-only Quick Login and email/password personas through the **Auth Admin API** | Use the branch `service_role` for this seed on the persistent branch only. |
| Production Auth | No change | Production never shows the Quick Login picker and never accepts preview-only passwords. |
| PR schema validation | Keep existing ephemeral PR branches for `supabase/**` | This decision does **not** replace the GitHub Integration branching path. |
| Cursor Cloud Agents | Keep existing `agent-*` ephemeral branches | This decision does **not** replace [`cloud-agent-ephemeral-stack.md`](../../engineering/how-to/run-cloud-agent-ephemeral-stack.md). |

---

## Seed contract

Reuse the fictional org/persona contract from
[`cloud-agent-ephemeral-stack.md`](../../engineering/how-to/run-cloud-agent-ephemeral-stack.md) and
[`dev/cloud-agent/seed-quick-login.mjs`](../../../dev/cloud-agent/seed-quick-login.mjs)
where it already matches. Extend the preview seed contract as follows:

| Requirement | Contract |
|-------------|----------|
| Org naming | Seed **fictional test org names** only. Do not use live Columbia Cloudworks or 3-A Equipment stand-ins. |
| Primary preview org | Provide one shared test org with at least one **Owner or Admin**, one **Technician**, and one **Viewer**. Each persona must be able to sign in and open at least one seeded work order in that org. |
| Viewer scope | The Viewer can open the seeded work order but still sees **no cost, inventory, or labor** data. |
| Technician scope | The Technician can open the seeded work order with technician permissions, but still **does not** see Delete. |
| Plain org member | A plain org member with no team is **not** a QA persona for this branch. |
| Second org isolation | Seed a second fictional org with its own work order so Org B users cannot see Org A work orders. |
| Quick Login | Limit this test feature to an isolated test backend. Never enable it against production Auth. |
| QA identities | Use only the approved fictional accounts for stable preview. Follow the one-time sign-in process in `AGENTS.md`. |

The repository's `AGENTS.md` lists the approved accounts and the access
checks for seeded preview sessions. Match each account to an active preview identity
before requesting a sign-in link. Keep personal accounts out of preview QA.

---

## Consequences

### Benefits

The decision brings the following benefits:

- Preview QA stops depending on production Auth sessions and live production
  rows.
- `preview.equipqr.app` can use Quick Login without widening production blast
  radius.
- Reviewers get a stable preview hostname with isolated test data instead of a
  mix of production state and per-PR ephemeral URLs.

### Tradeoffs

The decision carries the following tradeoffs:

- Supabase branching regains a fixed monthly compute cost of about **$9.80/mo**.
- Preview edge secrets, Auth configuration, and seed drift become explicit
  operational responsibilities again.
- Google Workspace and QuickBooks parity on the preview branch remain out of
  scope for this slice and continue to rely on local-stack verification.

---

## Cutover checklist

Routine releases reuse the existing preview branch. Use the original setup
requirements below only when replacing that branch.

### Branch and environment

Create the persistent branch with `with_data: false`. Confirm that the new
project reference differs from both the production project and the retired
preview branch. Never copy production rows.

In the GitHub `preview` environment, set `SUPABASE_PROJECT_REF` to the new
reference and `SYNC_PREVIEW_EDGE=true`. Confirm that `PUBLIC_SITE_URL`
points to `https://preview.equipqr.app`. Set the matching `SUPABASE_URL`
and `SUPABASE_ANON_KEY` for the Vercel build. Run **Sync deployment configuration**
for preview in `check` mode, review the result, then use `apply`.

### Authentication and data

Set the branch Auth site URL to `https://preview.equipqr.app` and align the
allowed redirects with that host. Provision only fictional test accounts on
the isolated branch through the Auth Admin API. Never seed production.

[Verify the deployed client](#verify-the-deployed-client) before testing
sign-in. Confirm that an owner or admin, a technician and a viewer can each
open a seeded work order with the expected permissions. Confirm that a
second test organization cannot read the first organization's orders.
Check that the Maps browser key allows `https://preview.equipqr.app/*`.

---

## Rollback

Pause sign-in testing if the client points to an unexpected project.
Restore the last working preview configuration in the GitHub `preview`
environment. Keep the URL and browser key together for the same preview
branch. Keep production credentials and data out of preview.

Run **Sync deployment configuration** for `preview` in `check` mode. Review
the changes before applying them. Redeploy the preview app if its build
variables changed. [Verify the deployed client](#verify-the-deployed-client)
before resuming tests. If the isolated branch is unavailable, leave testing paused.

---

## Explicitly out of scope

The decision excludes the following work:

- Copying production data into preview
- Changing production Auth behavior
- Enabling Quick Login on production
- Enabling Quick Login on a deployment with an unverified backend
- Merging the two revert writes
- Reopening #1485
- Google Workspace / QuickBooks OAuth parity on the preview branch
- Replacing ephemeral PR branches for `supabase/**`
- Replacing `agent-*` Cursor Cloud Agent branches

---

## References

The following pages give the background:

- [Preview Architecture Migration (#1033) — historical](../../archive/preview-architecture-migration.md)
- [Supabase Database Branching](./supabase-branching.md)
- [Cloud Agent Ephemeral Supabase Stack](../../engineering/how-to/run-cloud-agent-ephemeral-stack.md)
- [Supabase Branch Secrets Configuration](../how-to/configure-supabase-branch-secrets.md)
