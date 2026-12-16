# Testing guidelines

EquipQR follows a **testing trophy** strategy: fast unit and component tests carry most coverage; Playwright journey tests guard critical user flows.

## Philosophy

### Why the testing trophy?

As the product and test suite scale:

1. **Velocity**: Pure logic tests in Node run in milliseconds; only React surfaces pay the jsdom cost.
2. **Refactor resilience**: Component tests verify user-visible behavior; unit tests lock down pure business rules.
3. **Reliable teardown**: Vitest runs natively with a forks pool (no log-watching wrapper); React Query caches and Supabase handles are cleared in global teardown.
4. **Network isolation**: Vitest never hits real Supabase — the global client mock and scenario helpers intercept at the service boundary.

### Testing trophy (EquipQR style)

```text
         /\
        /  \       ← Playwright user regression (~10%) — auth, WO lifecycle, offline sync
       /----\
      /      \     ← Component tests (~20%) — RTL + jsdom for complex UI
     /--------\
    /          \   ← Unit tests (~70%) — pure utils, mappers, services, hook logic (mocked)
   --------------
```

## Where tests live (single convention)

**Sibling colocation only.** Put the Vitest file next to the module under test in the same directory. The `.test.ts` / `.test.tsx` / `.spec.ts` extension is the leaf sort — do **not** create `__tests__/` folders, `src/test/`, or `src/tests/`:

| Subject | Test file |
| --- | --- |
| `src/features/equipment/components/Foo.tsx` | `src/features/equipment/components/Foo.test.tsx` |
| `dev/lib/demoScenarioEngine.mjs` | `dev/lib/demoScenarioEngine.test.ts` |
| `e2e/pr-evidence/shared/evidence-helpers.ts` | `e2e/pr-evidence/shared/evidence-helpers.test.ts` (or a dedicated helper test beside it) |

Shared Vitest harness (setup, fixtures, mocks, journey renderers) lives at repo-root **`vitest/`** and is imported as `@vitest-harness/...`. The harness folder is not a place for product suites.

Playwright end-to-end specs stay under `e2e/` (separate from Vitest).

Run `npm run type-check:edge` to check all Edge Function entry points, including handlers without tests. The command allows Deno to import the existing SheetJS, esm.sh and JSR dependencies. Run `npm run test:edge` to execute the `*.deno.test.ts` files next to the modules. The `Edge Function & Script Tests` job in `ci.yml` runs both commands.

## Test infrastructure

### Vitest projects (environment isolation)

`vitest.config.ts` defines two Vitest 4 projects:

| Project | Environment | Scope |
| --- | --- | --- |
| `unit` | `node` | Pure-logic `*.test.ts` / `*.spec.ts` under `src/`, `dev/`, `e2e/**/*.test.ts`, `vitest/`, and `*.vitest.test.ts` beside shared edge helpers |
| `component` | `jsdom` | `*.test.tsx` / `*.spec.tsx` and browser-dependent co-located `*.test.ts` |

On Windows, `npm test` and `npm run test:component` run component tests in **four sequential shards** (~80 files each) so you get a summary between chunks instead of a long silent stretch. Linux/macOS CI uses the same shard count via GitHub Actions.

Run a single project (streams file results immediately):

```bash
npm run test:unit
npm run test:component
```

Single shard or verbose per-test output:

```bash
vitest run --project component --shard=1/4
vitest run --project component --reporter=verbose
```

### Network mocking (no real Supabase in Vitest)

The test setup mocks the network as follows:

- `@/integrations/supabase/client` is mocked globally in `vitest/setup-shared.ts`.
- Component tests seed data via `seedSupabaseMock()` from `@vitest-harness/mocks/supabase-scenario`.
- Do **not** point Vitest at local Docker Supabase — reserve real DB access for Playwright and pgTAP.

### Teardown

The test setup tears down state as follows:

- `createTestQueryClient()` registers clients for `afterAll` cache clearing.
- Supabase auth timers and WebSocket handles are never created thanks to the global mock.

## Test categories

### Unit tests (primary — ~70%)

**Location**: Sibling `*.test.ts` next to the source (or next to the script under `dev/`).

Appropriate for:

- Pure utility functions, formatters, mappers
- Service functions with mocked Supabase responses
- Validation schemas (Zod)
- Script and build-tool regression tests beside the script they cover

**Example**:

```typescript
import { describe, it, expect } from 'vitest';
import { formatWorkingHours } from '@/utils/formatting';

describe('formatWorkingHours', () => {
  it('formats large numbers with commas', () => {
    expect(formatWorkingHours(1500)).toBe('1,500');
  });
});
```

### Component tests (~20%)

**Location**: Sibling `*.test.tsx` next to the component or page under test.

Mount UI with React Testing Library and jsdom. Mock only at external boundaries (Supabase), not internal hooks.

**Characteristics**:

- Use `userEvent` for interactions
- Assert on visible text, ARIA roles, navigation, toasts
- Seed data via `seedSupabaseMock()`

**Example**:

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen, waitFor } from '@testing-library/react';
import { renderJourney } from '@vitest-harness/journey/render-journey';
import { seedSupabaseMock } from '@vitest-harness/mocks/supabase-scenario';
import { equipment } from '@vitest-harness/fixtures/entities';

describe('Work Order Creation Journey', () => {
  beforeEach(() => {
    seedSupabaseMock({
      equipment: [equipment.forklift1],
      work_orders: [],
    });
  });

  it('allows admin to create a work order from equipment details', async () => {
    const user = userEvent.setup();

    renderJourney({
      persona: 'admin',
      route: `/dashboard/equipment/${equipment.forklift1.id}`,
    });

    await waitFor(() => {
      expect(screen.getByText(equipment.forklift1.name)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /create work order/i }));
    await user.type(screen.getByLabelText(/title/i), 'Oil change required');
    await user.click(screen.getByRole('button', { name: /submit/i }));

    await waitFor(() => {
      expect(screen.getByText(/work order created/i)).toBeInTheDocument();
    });
  });
});
```

**Do's**:

- ✅ Use `renderJourney({ persona, route })` for full-page flows
- ✅ Use `userEvent.setup()` for interactions
- ✅ Assert on visible outcomes
- ✅ Seed test data via `seedSupabaseMock()`

**Don'ts**:

- ❌ Mock internal hooks with `vi.mock('@/features/.../hooks/useXyz')` unless testing the hook itself
- ❌ Assert on implementation details unrelated to user-visible behavior
- ❌ Hit real Supabase from Vitest
- ❌ Add `__tests__/` folders or centralized `src/tests/` suites

### E2E journey tests (~10%)

**Location**: `e2e/user/` (Playwright)

Reserve for critical flows that need a real local stack: auth lifecycle, work order creation, offline sync, OAuth integrations. See [e2e-user-regression.md](../how-to/run-user-regression-tests.md).

## Test harness

Shared helpers live under repo-root `vitest/` (`@vitest-harness/*`).

### Persona-based rendering

```typescript
import { renderJourney } from '@vitest-harness/journey/render-journey';

renderJourney({
  persona: 'technician',
  route: '/dashboard/work-orders',
});
```

Available personas: `owner`, `admin`, `teamManager`, `technician`, `viewer`.

### Supabase scenario mock

```typescript
import { seedSupabaseMock, resetSupabaseMock } from '@vitest-harness/mocks/supabase-scenario';

beforeEach(() => {
  resetSupabaseMock();
  seedSupabaseMock({
    equipment: Object.values(equipment),
    work_orders: Object.values(workOrders),
  });
});
```

## Playwright user regression

Local browser tests against `http://localhost:8080` with seeded Dev Quick Login users.

```bash
npm run test:e2e:critical              # headless critical (default)
npm run test:e2e:critical     # headless critical
npm run test:e2e:full         # headless full suite
```

## Running tests

```bash
# Full Vitest suite (unit, then component — phased progress)
npm test

# Unit or component project only
npm run test:unit
npm run test:component

# Watch mode
npm run test:watch

# With coverage
npm run test:coverage

# Database tests (pgTAP) — requires local Supabase
npm run db:start
npm run test:db
```

## Database tests (pgTAP)

**Location**: `supabase/tests/`

Validates RLS policies, triggers, and schema constraints. Requires local Supabase — not run inside Vitest.

CI runs every suite in `.github/workflows/database-tests.yml` on pull requests to `preview` and `main` that change `supabase/migrations/`, `supabase/tests/`, or `supabase/config.toml`.

Always run through `npm run test:db`. The Linux stack runs under the `equipqr-linux` project from `tmp/linux-stack/runtime`, so a bare `npx supabase test db` from the repo root looks for the default project's containers and fails. To run selected files, pass the runtime workdir:

```bash
npx supabase test db --workdir tmp/linux-stack/runtime supabase/tests/20_product_onboarding_status.sql
```

Each test file must contain a single `plan()`/`finish()` transaction. After impersonating a user with `SET LOCAL ROLE authenticated`, run `RESET ROLE` before fixture setup or superuser-only checks.

## Coverage expectations

Each test layer has the following coverage expectation:

- **Unit + component**: Broad happy paths and critical error states
- **Global threshold**: Enforced by CI ratchet on merged shard coverage
- **Don't chase 100%**: Avoid brittle edge-case tests with low product value

## File organization

```text
vitest/                           # Shared harness only (not product suites)
├── setup-shared.ts
├── setup.ts
├── fixtures/
├── journey/
└── mocks/

src/features/equipment/
├── components/
│   ├── Foo.tsx
│   └── Foo.test.tsx              # Sibling colocation
dev/lib/
├── demoScenarioEngine.mjs
└── demoScenarioEngine.test.ts
e2e/user/                         # Playwright (not Vitest)
```

## Migration from old patterns

If you encounter tests that:

- Mock hooks directly for feature behavior → rewrite as a component test or unit test the pure logic
- Use `renderHookAsPersona` for feature logic → prefer `createTestQueryClient()` wrapper or a page-level component test
- Live under `__tests__/`, `src/test/`, or `src/tests/` → move to a sibling `*.test.*` beside the subject (harness → `vitest/`)

## DSR cockpit required coverage

The following tests cover the data subject request (DSR) cockpit:

- `supabase/functions/manage-dsr-request/manage-dsr-request.deno.test.ts`
- `supabase/tests/07_dsr_cockpit_behavior.sql`
- `src/features/dsr/api/dsrApi.spec.ts`

Before promoting cockpit changes:

```bash
npm run test -- src/App.routes.test.tsx
npm run test -- src/features/dsr/api/dsrApi.spec.ts
deno test --allow-env --allow-net supabase/functions/manage-dsr-request/manage-dsr-request.deno.test.ts
npm run test:db
```

## PII redaction before publishing captures

Before publishing docs-media or PR evidence taken from production data,
rewrite page text nodes in-browser:

| Kind | Replacement |
| --- | --- |
| Phone | `+1 (555) 867-5309` |
| Email | `local@example.com` |
| Street | `123 Main St` |
| City | `Springfield` |
| ZIP | `12345` |

Keep US states. Names of public business partners (for example Matt,
Nick) are OK to show.

PR visual evidence is published with `gh` auth only
(`bash dev/linux/pr-evidence.sh publish --flow <flow> --pr <n>`). The files
go to the public `pr-evidence` branch, so the visual review must confirm
nothing sensitive is in frame.
See `dev/pr-evidence/README.md` and `e2e/pr-evidence/README.md`.
