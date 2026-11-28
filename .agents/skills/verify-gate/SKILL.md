---
name: verify-gate
description: Run deterministic verification commands across TypeScript, linting, Vitest tests, and Supabase Edge Functions before committing or opening PRs.
---

# Verify gate

Use this skill to deterministically verify code quality and prevent regressions in EquipQR.

## Verification commands

Always run these commands in the canonical Ubuntu WSL2 environment (`/home/viralarchitect/projects/EquipQR`):

### 1. TypeScript & lint
```bash
# TypeScript check (app + node projects; bare `npx tsc --noEmit` checks nothing)
npm run type-check

# Full repository lint (ESLint, Biome, markdownlint across .agents and AGENTS.md)
npm run lint:all

# Canonical Linux verification script
bash dev/linux/verify.sh

# Check markdown links in docs and AGENTS.md
npm run verify:docs-index
```

### 2. Frontend unit & component tests
```bash
# Run Vitest test suite
npm test

# Run a specific test file
npm test -- src/path/to/file.test.ts
```

### 3. Supabase Edge Functions (Deno)
```bash
# Type-check edge function entrypoints
deno check --config supabase/functions/deno.json supabase/functions/*/index.ts

# Run Edge Function tests (every *.deno.test.ts; CI runs the same script)
npm run test:edge

# Run .github/scripts node:test suites (issue automation, schema drift)
npm run test:gh-scripts
```

### 4. Schema & migrations reference
```bash
# Verify schema reference dump matches latest migration
npm run verify:schema-reference
```

## Quality rules
Apply the following quality rules:

1. **Zero `as unknown as`:** Do not bypass TypeScript types. Derive domain models from `Tables<'table_name'>` in `src/integrations/supabase/types.ts`.
2. **Deterministic Checks:** Every change must exit code 0 on `npm run type-check` and `npm run lint:all`.
