# Coding standards and UI system guide

This guide documents the comprehensive coding standards and UI system for EquipQR, providing consistent design tokens, components, patterns, and development practices.

## Coding standards

### TypeScript

From `tsconfig.json` – baseUrl `@/*`, allowJs true, but prefer explicit types. Avoid `any` (warn via ESLint); use interfaces for props/data (for example, `interface Equipment { id: string; ... }`). Define types in `src/types/` (for example, `equipment.ts`).

#### TypeScript usage
```typescript
// ✅ Good: Proper typing
interface EquipmentProps {
  equipment: Equipment;
  onEdit: (id: string) => void;
}

const EquipmentCard: React.FC<EquipmentProps> = ({ equipment, onEdit }) => {
  // Implementation
};

// ❌ Bad: Using any
const EquipmentCard = ({ equipment }: any) => {
  // Implementation
};
```

### ESLint

Follow `eslint.config.js` – no unused vars/explicit any (warn), React hooks rules. Run `npm run lint` before commits. Use `typescript-eslint` for TS-specific rules.

### Lint catalog (edited files)

Edited `.ts` / `.tsx`, `.md` / `.mdc`, `.sh`, and `.github/workflows`
files must pass the lint catalog (`etc/lint/targets.json` via Cursor
`lint-on-edit` → `dev/lint-catalog.mjs`). Hook mode is fail-closed and
uses the per-file argv on each row (ESLint `--max-warnings 0`,
markdownlint `--no-globs`, Vale, ShellCheck, actionlint). Fallow is
project-only (`npm run lint:all`).

**Prose policy:** Vale checks every documentation page against the
[documentation style guide](./documentation-style-guide.md). The rules
live in `etc/vale/styles/EquipQR/`, and `etc/vale/vale.ini` sets the
scope. Run `npm run lint:prose` to check every page. Blocking rules fail
the catalog. Warning rules print a finding and pass.

**Markdown policy:** high-signal rules only in `.markdownlint-cli2.jsonc`
— fix enabled rules (fenced-code language `MD040`, bare URLs `MD034`,
reference links `MD052`, trailing whitespace `MD009`). Do **not** churn
suppressed rules: `MD013` / `MD024` / `MD025` / `MD033` / `MD036` /
`MD041` (pre-existing), plus `MD060` (compact tables), `MD022` / `MD032`
/ `MD031` (spacing around headings/lists/fences in tight `.mdc` layouts).
`npm run lint:md` scopes to `.agents/**` and `AGENTS.md`; legacy
`docs/**` is out of enforced scope until migrated.

**Fallow exceptions policy:** `npm run lint:all` requires the fallow
dead-code scan to report 0 issues and the duplication scan 0 clone
groups. Reach zero by fixing findings, not by adding exceptions:

1. Fix the finding first; an exception is the last resort.
2. Make an exception as narrow as fallow allows: one export name, not
   `"*"`; one line (`fallow-ignore-next-line`), not the whole file.
3. Directory-level ignores whose path explains them (generated code,
   vendored UI kit, test harness) need no comment. Every other exception
   needs a one-line reason, either next to it or in the list below,
   because `.fallowrc.json` cannot hold comments.

Reasons for the `.fallowrc.json` entries that are not self-explanatory:

- `ignoreExports` `src/pages/features/data/*Data.ts`: the marketing
  feature pages share one data shape, so each file exports the same six
  names (`benefits`, `capabilities`, `content`, `heroIcon`, `showcases`,
  `steps`). This would trigger `duplicate-exports`. fallow 2.88.0 does not
  apply per-file `overrides` to that rule, so the six names are listed
  instead of `"*"`.
- `ignoreDependencies` `@size-limit/file`: a `size-limit` plugin that is
  loaded by name from the `size-limit` key in `package.json`, never
  imported.
- `ignoreDependencies` `tailwindcss-animate`: loaded by
  `tailwind.config.ts`. The scanner counts that file as test-only.
- `ignoreDependencies` `us-atlas`: `npm run generate:state-vectors`
  (`dev/generate-state-vectors.mjs`) reads its JSON from `node_modules`
  by file path, which the scanner cannot see.
- `usedClassMembers` `invalidateOrganizationMemberRelated`,
  `invalidateOrganizationInvitationRelated`: called through the
  `cacheManager` singleton in `src/services/backgroundSync.ts`, which the
  scanner does not trace.
- `entry`: scripts run from `package.json`, workflows, shell scripts or
  docs rather than imported. `dev/**/*.test.mjs` is listed because the
  scanner does not treat `*.test.mjs` as tests, while `vitest.config.ts`
  runs them. `dev/invoice-export-smoke.deno.ts` is a manual smoke test
  (run it with `deno run -A dev/invoice-export-smoke.deno.ts` against a
  running local Supabase stack). The test drives the real QuickBooks invoice
  export handler with an in-memory Intuit fixture.
- Inline `fallow-ignore-next-line unused-class-member` on
  `generateWorksheet` / `generatePDF` in the work-order PDF services: both
  are called on the instance returned by `create()`, whose type the
  scanner cannot follow.

`npm run fallow:scan:production` runs the dead-code scan without counting
tests as usage. The audit is a report, not a gate: the audit still lists test-support
files and some exports that only tests reach, and fallow has no
production-only ignore patterns to scope those out.

### Naming conventions

Use the following naming conventions:

- **Variables/Functions**: camelCase (for example, `fetchEquipment`)
- **Components/Types**: PascalCase (for example, `EquipmentCard`)
- **Constants**: UPPER_SNAKE_CASE (for example, `DEFAULT_STALE_TIME`)
- **Queries**: Descriptive TanStack keys (for example, `['work-orders', orgId, status]`)

### Error handling

Use try/catch in services; propagate via TanStack Query errors. Components: Show user-friendly messages (for example, via `useAppToast`). Log with context (user/org ID).

```typescript
// ✅ Good: Proper error handling
const useEquipment = (orgId: string) => {
  return useQuery({
    queryKey: ['equipment', orgId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('equipment')
        .select('*')
        .eq('organization_id', orgId);
      
      if (error) {
        console.error('Failed to fetch equipment:', error);
        throw new Error(`Failed to load equipment: ${error.message}`);
      }
      
      return data;
    },
    retry: 3,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000)
  });
};
```

### Performance

Memoize with `useMemo`/`useCallback`. Lazy-load routes/components. Limit re-renders with `React.memo`. In Supabase queries, use `select()` for specific fields to reduce payload.

```typescript
// Expensive calculations
const expensiveValue = useMemo(() => 
  calculateComplexMetrics(equipment), 
  [equipment]
);

// Stable callback references
const handleEquipmentUpdate = useCallback((id: string, data: EquipmentData) => {
  updateEquipment.mutate({ id, data });
}, [updateEquipment]);

// Lazy load heavy components
const FleetMap = lazy(() => import('./pages/FleetMap'));

// Wrap in Suspense
<Suspense fallback={<LoadingSpinner />}>
  <FleetMap />
</Suspense>
```

### Comments

JSDoc for hooks/components. Reference docs for complex logic (for example, "// See database-schema.md for RLS details").

## UI system guide

This guide documents the comprehensive UI system implemented for EquipQR, providing consistent design tokens, components, and patterns.

### Design tokens

#### Colors
All colors are defined as CSS variables in `src/index.css` and exposed through Tailwind utilities:

```css
:root {
  /* Primary colors */
  --primary: 258 82% 57%;
  --primary-foreground: 210 40% 98%;
  
  /* Semantic colors */
  --success: 142 76% 36%;
  --warning: 38 92% 50%;
  --destructive: 0 84.2% 60.2%;
  --info: 217 91% 60%;
  
  /* Brand colors */
  --brand: var(--primary);
  --brand-foreground: var(--primary-foreground);
}
```

#### Spacing
Consistent spacing tokens for content padding:

```css
:root {
  --content-padding: 1.5rem; /* p-6 */
  --content-padding-sm: 1rem; /* p-4 */
  --content-padding-xs: 0.75rem; /* p-3 */
  --content-padding-lg: 2rem; /* p-8 */
}
```

#### Typography
Standardized font sizes and line heights:

```css
:root {
  --font-size-xs: 0.75rem;
  --font-size-sm: 0.875rem;
  --font-size-base: 1rem;
  --font-size-lg: 1.125rem;
  --font-size-xl: 1.25rem;
  --font-size-2xl: 1.5rem;
  --font-size-3xl: 1.875rem;
}
```

#### Shadows
Consistent shadow system:

```css
:root {
  --shadow-sm: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  --shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1);
  --shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1);
  --shadow-lg: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);
  --shadow-xl: 0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1);
}
```

#### Z-index scale
Organized z-index system:

```css
:root {
  --z-dropdown: 1000;
  --z-sticky: 1020;
  --z-fixed: 1030;
  --z-modal-backdrop: 1040;
  --z-modal: 1050;
  --z-popover: 1060;
  --z-tooltip: 1070;
  --z-toast: 1080;
}
```

## Layout components

### Page component
Provides consistent page layout with standardized padding and max-width:

```tsx
import Page from '@/components/layout/Page';

<Page maxWidth="7xl" padding="responsive">
  <h1>Page Content</h1>
</Page>
```

**Props:**
- `maxWidth`: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl' | '6xl' | '7xl' | 'full'
- `padding`: 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'responsive'
- `centered`: boolean (default: true)

### `PageHeader` component
Standardized page headers with breadcrumbs and actions:

```tsx
import PageHeader from '@/components/layout/PageHeader';

<PageHeader
  title="Page Title"
  description="Page description"
  breadcrumbs={[
    { label: 'Dashboard', href: '/dashboard' },
    { label: 'Current Page', href: '#' }
  ]}
  actions={<Button>Add Item</Button>}
/>
```

## Form components

### `TextField`
Standardized text input with validation:

```tsx
import TextField from '@/components/form/TextField';

<TextField
  name="email"
  label="Email Address"
  type="email"
  placeholder="Enter your email"
  description="We'll never share your email"
  required
/>
```

### `SelectField`
Dropdown select with options:

```tsx
import SelectField from '@/components/form/SelectField';

<SelectField
  name="role"
  label="Role"
  placeholder="Select a role"
  options={[
    { value: 'admin', label: 'Administrator' },
    { value: 'user', label: 'User' }
  ]}
  required
/>
```

### `TextareaField`
Multi-line text input:

```tsx
import TextareaField from '@/components/form/TextareaField';

<TextareaField
  name="description"
  label="Description"
  placeholder="Enter description"
  rows={4}
/>
```

## UI components

### Skeleton
Loading state placeholder:

```tsx
import { Skeleton } from '@/components/ui/skeleton';

<Skeleton className="h-4 w-[250px]" />
<Skeleton className="h-4 w-[200px]" />
```

### `EmptyState`
Consistent empty state messaging:

```tsx
import EmptyState from '@/components/ui/empty-state';

<EmptyState
  icon={Package}
  title="No items found"
  description="Get started by creating your first item."
  action={<Button>Create Item</Button>}
/>
```

### `TableToolbar`
Search, filters, and bulk actions for tables:

```tsx
import TableToolbar from '@/components/ui/table-toolbar';

<TableToolbar
  searchValue={searchValue}
  onSearchChange={setSearchValue}
  searchPlaceholder="Search items..."
  selectedCount={selectedItems.length}
  bulkActions={[
    { label: 'Delete', onClick: handleDelete, icon: <Trash2 /> }
  ]}
  actions={<Button>Add Item</Button>}
/>
```

## Dialog system

### Standardized sizes
Dialogs now support consistent sizing:

```tsx
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

<Dialog>
  <DialogContent size="lg">
    <DialogHeader>
      <DialogTitle>Large Dialog</DialogTitle>
    </DialogHeader>
    {/* Content */}
  </DialogContent>
</Dialog>
```

**Available sizes:**
- `sm`: max-w-sm
- `md`: max-w-lg (default)
- `lg`: max-w-2xl
- `xl`: max-w-4xl
- `full`: max-w-[95vw] max-h-[95vh]

## Toast system

### `useAppToast` hook
Standardized toast notifications:

```tsx
import { useAppToast } from '@/hooks/useAppToast';

const { success, error, warning, info } = useAppToast();

// Usage
success({ title: 'Success!', description: 'Operation completed' });
error({ title: 'Error!', description: 'Something went wrong' });
warning({ title: 'Warning!', description: 'Please check input' });
info({ title: 'Info', description: 'Here is information' });
```

## Icon system

### Standardized sizes
Consistent icon sizing throughout the application:

```tsx
import LucideIcon from '@/components/ui/LucideIcon';

<LucideIcon icon={Package} size="sm" />   // 16px
<LucideIcon icon={Package} size="base" /> // 20px (default)
<LucideIcon icon={Package} size="lg" />   // 24px
<LucideIcon icon={Package} size="xl" />   // 28px
```

**Available sizes:**
- `xs`: 12px
- `sm`: 16px
- `base`: 20px (default)
- `lg`: 24px
- `xl`: 28px
- `2xl`: 32px

## Organization branding

### CSS variables
Organization colors are now applied via CSS variables:

```tsx
// AppSidebar automatically applies organization branding
const sidebarStyle = {
  '--brand': orgBackgroundColor,
  '--brand-foreground': isLightBrand ? '#1a1a1a' : '#ffffff',
  backgroundColor: orgBackgroundColor,
};
```

This mapping allows consistent usage of `text-brand-foreground`, `bg-brand`, and so on throughout the application.

## Accessibility

### Focus management
All interactive elements use consistent focus rings:

```css
:root {
  --focus-ring-width: 2px;
  --focus-ring-offset: 2px;
  --focus-ring-color: hsl(var(--ring));
}
```

### ARIA attributes
Form components automatically include proper ARIA attributes:
- `aria-invalid` for validation states
- `aria-describedby` for descriptions and error messages
- `aria-current="page"` for breadcrumbs

## Dark mode

All design tokens support dark mode with appropriate color adjustments. Dark mode shadows use higher opacity values for better visibility.

## Usage guidelines

### Do's
Follow these practices:

- ✅ Use design tokens instead of hard-coded values
- ✅ Use Page component for consistent layout
- ✅ Use PageHeader for page titles and breadcrumbs
- ✅ Use form field components for all forms
- ✅ Use EmptyState for empty list states
- ✅ Use Skeleton for loading states
- ✅ Use useAppToast for notifications
- ✅ Use proper TypeScript types
- ✅ Follow naming conventions
- ✅ Handle errors gracefully
- ✅ Memoize expensive operations

### Don'ts
Avoid these practices:

- ❌ Don't use hard-coded hex colors
- ❌ Don't use inline styles for spacing
- ❌ Don't create custom form fields without using the base components
- ❌ Don't use raw text-gray-* classes (use design tokens)
- ❌ Don't create custom loading states (use Skeleton)
- ❌ Don't use `any` type
- ❌ Don't skip error handling
- ❌ Don't forget to memoize callbacks

## Migration guide

### Replacing hard-coded colors
```tsx
// Before
<div className="text-gray-600 bg-gray-100">

// After
<div className="text-muted-foreground bg-muted">
```

### Using page layout
```tsx
// Before
<main className="p-3 sm:p-4 lg:p-6 xl:p-8 max-w-7xl mx-auto">

// After
<Page maxWidth="7xl" padding="responsive">
```

### Standardizing forms
```tsx
// Before
<div className="space-y-2">
  <label>Name</label>
  <input />
  <p className="text-red-500">Error message</p>
</div>

// After
<TextField
  name="name"
  label="Name"
  required
/>
```

This UI system and coding standards ensure consistency, accessibility, and maintainability across the entire application.
