# Database function grants

EquipQR exposes client functions in the `public` schema. Client functions run as
`SECURITY INVOKER`. When a function needs elevated privileges, its public entry
point forwards the original arguments to an implementation in a schema outside
the Data API. The implementation checks the caller and the organization.

## Access by role

The `anon` role can call five public token or link functions. Three
delegate to `rpc_private`. The `authenticated` role can call reviewed client
functions and row security helpers. The `service_role` role can also call
backend functions. The `PUBLIC` role has no default execute grant on
application functions.

The [grant allowlists](../../../dev/security-definer-rpc-allowlists.json) classify
business operations by role. The [signature tests](../../../supabase/tests/45_rpc_signatures.sql)
pin the exact overloads and grants for public calls backed by `rpc_private`.
The [inventory](./security-definer-rpc-inventory.md) lists privileged functions
that remain in `public`, including triggers and backend jobs.

## Implementation rules

Keep `rpc_private` out of Data API schemas and extra search paths. Grant
client roles schema usage and execute on the specific functions they call
through an invoker. Never grant those roles create privileges in this schema.

Update business logic in the private implementation. Preserve the public
argument names, types, defaults, return type and volatility. Pin the search
path on each implementation and its public entry point.

The 16-argument historical work order implementation has the suffix
`_legacy` to distinguish it from the overload with an optional timeline.
Existing policies and views reference the original function objects.
Moving them with `ALTER FUNCTION ... SET SCHEMA` preserves these references.

Internal tables have restrictive policies that deny reads and writes by
both client roles. Keep service operations behind the existing checks.
Limit identity checks such as `is_user_google_oauth_verified` to the service role.

## Regression checks

`npm run verify:rpc-allowlists` compares grant classifications with the
migrations. `npm run test:db` verifies that the public and private role
grants match and that the exposed schemas have no client-callable definers.

`node dev/generate-security-definer-rpc-inventory.mjs` lists public definers.
Expect zero client grants. With multiple local stacks, set
`EQUIPQR_DB_CONTAINER` to the target database container name.

`node dev/ci/check-advisors.mjs` requires zero findings in both hosted
reports, including informational items. The hosted check uses the selected environment's `SUPABASE_PROJECT_REF` and
`SUPABASE_ACCESS_TOKEN`. The manual preview configuration check and production
readiness dry run read the current state of their respective projects. A dry run
does not simulate pending migrations or certify a future deployment.

[Authorization evidence](./security-definer-rpc-audit.md) records the checks
inside the reviewed functions. [Supabase's guidance on row security](https://supabase.com/docs/guides/database/postgres/row-level-security)
describes the separation between privileged functions and exposed schemas.
