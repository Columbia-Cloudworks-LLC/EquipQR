# Contributing to EquipQR

This file covers branching, reviews, and how to land a change.

## Table of contents

This page contains the following sections:

- [Project Overview](#project-overview)
- [Branching Model](#branching-model)
- [Versioning & Release Process](#versioning--release-process)
- [Development Workflow](#development-workflow)
- [CI/CD Policy](#cicd-policy)
- [Reporting Issues](#reporting-issues)
- [Support Contact](#support-contact)
- [Coding Guidelines](#coding-guidelines)
- [Pull Request Guidelines](#pull-request-guidelines)

## Project overview

EquipQR is a QR-first work order app for heavy equipment repair shops, built with React, TypeScript, and Supabase.

**Key Technologies:**
- Frontend: React 19, TypeScript, Vite
- Backend: Supabase (PostgreSQL, Auth, Storage, Edge Functions)
- Styling: Tailwind CSS, shadcn/ui
- State: TanStack Query
- Testing: Vitest, React Testing Library

## Branching model

EquipQR uses a **feat → preview → main** train (#1282). Authoritative policy: [`docs/operations/concepts/git-and-deploy.md`](./docs/operations/concepts/git-and-deploy.md).

### Branch environments

Each branch has the following purpose and deployment:

| Branch | Purpose | Deployment | Public URL |
|--------|---------|------------|------------|
| `main` | Production source of truth | Vercel Production (promote gate) | equipqr.app |
| **`preview`** | Integration / pre-production train | Vercel **Preview** | preview.equipqr.app |
| **`feat/*`** | One feature at a time | Vercel **Preview** per PR | Commit-specific `*.vercel.app` URL |

> Current live preview still uses production Supabase. The approved target is a
> new persistent dataless preview branch documented in
> [`docs/operations/concepts/preview-persistent-branch.md`](./docs/operations/concepts/preview-persistent-branch.md).
> Ephemeral Supabase PR branches still validate `supabase/**` changes only.

### Branch flow

A change moves through the following branches:

1. **Feature branches** (off `preview`)
   - `git fetch origin preview` then `git switch -c feat/<short-name> origin/preview`
   - Open PR with `--base preview`
   - CI + Supabase PR branch (when migrations change) must pass before merge
   - Accumulate CHANGELOG `[Unreleased]`; **do not** bump `package.json`

2. **Preview QA**
   - Vercel assigns a commit-specific URL per push/PR — use that for day-to-day validation
   - After merge to git **`preview`**, **`preview.equipqr.app`** updates via normal Vercel deploys

3. **Production** (`main`)
   - Promote via **`preview` → `main`** (or `/release`) with version bump + empty Unreleased
   - **Production Release Readiness** runs `vercel promote`

4. **Stacked pull requests**
   - A stack is several branches and several pull requests. The bottom PR targets `preview`. Each next PR targets the branch immediately below it.
   - Many commits on one branch are not a stacked PR. One PR that mixes separable changes is not a stacked PR.
   - Authoritative workflow: [`docs/engineering/concepts/stacked-pull-requests.md`](./docs/engineering/concepts/stacked-pull-requests.md).

5. **Hotfixes**
   - Prefer `fix/*` → `preview` then promote; emergencies may PR into `main` then back-merge `preview`

**Note**: Version tags are created automatically when `package.json` is updated on `main`. See [Versioning & Release Process](#versioning--release-process) below.

## Versioning & release process

EquipQR uses **semantic versioning**. GitHub Actions creates tags when a bumped `package.json` lands on `main`. Keep entries user-focused in [`CHANGELOG.md`](CHANGELOG.md).

### How it works

Versioning works as follows:

1. **Feature PRs into `preview`**:
   - Accumulate short `[Unreleased]` bullets
   - Do **not** bump `package.json`

2. **`/release` promote (`preview` → `main`)**:
   - Choose one SemVer for the whole batch
   - Empty `[Unreleased]` into one `## [X.Y.Z] - YYYY-MM-DD` section
   - Bump `package.json`, `package-lock.json`, and the README version badge

3. **`version-tag.yml`**:
   - Runs when that bumped `package.json` lands on `main`
   - Validates semver format (x.y.z)
   - Creates annotated git tag `vX.Y.Z` if it does not already exist
   - Pushes the tag to origin

### Semantic versioning guidelines

Choose the version increment with the following guidelines:

- **Major** (X.0.0): Only when the user requests a breaking customer-visible change
- **Minor** (X.Y.0): New customer-visible capability or meaningful workflow expansion
- **Patch** (X.Y.Z): Fixes, security without product-shape change, batched dependencies, small UX corrections
- Do not cut a patch for a single Dependabot bump

### Version display

The application displays the current version in the footer:
- Local development: `vdev`
- Deployed environments: Shows the version from the latest git tag (for example, `v1.2.3`)

### Rollback

If a version is created incorrectly:

```bash
# Delete tag locally and remotely
git tag -d vX.Y.Z
git push origin --delete vX.Y.Z

# Delete GitHub Release via GitHub UI (Releases → Delete)

# Revert package.json commit if needed
git revert <commit-sha>
git push origin <branch>
```

### Reference documentation

For technical details on CI/CD workflows including version tagging, see [`docs/operations/reference/ci-cd-pipeline.md`](./docs/operations/reference/ci-cd-pipeline.md).

## Development workflow

### Setting up your development environment

To set up your development environment, complete the following steps:

1. **Clone the repository**:
   ```bash
   git clone https://github.com/Columbia-Cloudworks-LLC/EquipQR.git
   cd EquipQR
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Set up environment variables**:
   - Copy `.env.example` to `.env`
   - Fill in required values (see [README.md](./README.md))

4. **Start development server**:
   ```bash
   npm run dev
   ```

### Making changes

To make a change, complete the following steps:

1. Branch off `origin/preview`: `git switch -c feat/<short-name> origin/preview`
2. Follow the coding guidelines below
3. Write tests for new features
4. Run linting and tests before pushing:
   ```bash
   npm run lint
   npm run type-check
   npm run test
   ```

### Pushing your work

```bash
# Push your feature branch
git push -u origin feat/<short-name>

# Open a PR targeting preview
gh pr create --base preview --head feat/<short-name> --title "Your feature description"
```

## CI/CD policy

### Pull requests to `preview`

**On Pull Requests** (for example, `feat/*` → `preview`):
- ✅ Linting (ESLint)
- ✅ Type checking (TypeScript)
- ✅ Unit tests with coverage
- ✅ Build validation
- ✅ Security scan (npm audit)
- ✅ Preview release-metadata (Unreleased notes; no package version bump)

### Main branch (`main`)

**Strict Requirements**:
- ✅ All CI checks must pass
- ✅ Preview deployment must be successful
- ✅ At least 1 maintainer review
- ✅ No force pushes or deletions

## Reporting issues

The project welcomes bug reports, feature requests, and questions.

### Before reporting

Before you report an issue, complete the following checks:

1. Search existing issues to avoid duplicates
2. Check the [documentation](./docs/)
3. Verify the issue on the latest version

### Creating an issue

Include the following information:

**For Bug Reports:**
- **Summary**: Brief description of the problem
- **Reproduction Steps**: Detailed steps to reproduce
- **Expected Behavior**: What should happen
- **Actual Behavior**: What actually happens
- **Environment**:
  - Browser/OS version
  - EquipQR version (check footer)
  - Organization role (admin, technician, and so on)
- **Screenshots/Logs**: If applicable
- **Additional Context**: Any other relevant information

**For Feature Requests:**
- **Use Case**: Describe the problem you're trying to solve
- **Proposed Solution**: Your idea for solving it
- **Alternatives**: Other approaches you've considered
- **Impact**: Who would benefit from this feature

**For Questions:**
- **Context**: What are you trying to accomplish
- **What You've Tried**: Steps you've already taken
- **References**: Links to relevant docs or code

### Labels

Use these labels to categorize your issue:
- `bug`: Something isn't working
- `enhancement`: New feature or request
- `question`: Further information requested
- `documentation`: Improvements or additions to docs
- `good first issue`: Good for newcomers

## Support contact

### For customers

If you're a EquipQR customer experiencing issues or need support:

**Email**: [nicholas.king@columbiacloudworks.com](mailto:nicholas.king@columbiacloudworks.com)

Please include:
- Your organization name
- Description of the issue
- Any error messages or screenshots
- Urgency level (critical, high, normal, low)

### For general bugs and features

Please use GitHub Issues for:
- Bug reports
- Feature requests
- General questions about the codebase

A public issue keeps a record that benefits the entire community.

## Coding guidelines

EquipQR follows strict coding standards to maintain quality and consistency.

### Language & style

Follow these language and style rules:

- **TypeScript**: Use TypeScript for all new code
- **Strict Mode**: Enable strict type checking
- **No `any`**: Avoid `any` type; use proper types or `unknown`
- **ESLint**: Follow the project's ESLint configuration
- **Formatting**: Code is auto-formatted (handled by tooling)

### Architecture patterns

Follow the patterns in the [architecture page](./docs/engineering/concepts/architecture.md):

1. **Component Hierarchy**:
   - Pages: `src/pages/` (route-level, <300 LOC)
   - Features: `src/components/[feature]/` (for example, `equipment/`, `work-orders/`)
   - UI Primitives: `src/components/ui/` (shadcn-style, no business logic)

2. **Data Patterns**:
   - Custom Hooks: `src/hooks/` for data fetching (TanStack Query)
   - Services: `src/services/` for business logic (stateless)
   - Contexts: `src/contexts/` for global state (Auth, Organization, Settings)

3. **File Naming**:
   - Components: PascalCase (for example, `EquipmentList.tsx`)
   - Files/folders: kebab-case (for example, `equipment-list.tsx`)
   - Hooks: `use` prefix (for example, `useEquipment.ts`)

### Multi-tenancy

**Critical**: Every database query must filter by `organization_id`:

```typescript
// ✅ Correct
const { data } = await supabase
  .from('equipment')
  .select('*')
  .eq('organization_id', orgId);

// ❌ Wrong - security vulnerability!
const { data } = await supabase
  .from('equipment')
  .select('*');
```

### Testing

EquipQR follows a **journey-first** testing strategy. See [`docs/engineering/reference/testing-guidelines.md`](./docs/engineering/reference/testing-guidelines.md) for complete details.

**Key principles**:
- **Default to journey tests**: Render real pages, use `userEvent`, assert on visible outcomes
- **Mock at boundaries**: Mock Supabase client, not internal hooks
- **Unit tests are selective**: Use for pure utilities and complex business rules only
- Aim for >70% code coverage

```bash
# Run tests
npm run test

# Unit or component project only
npm run test:unit
npm run test:component

# With coverage
npm run test:coverage

# Watch mode
npm run test:watch
```

**Journey test template** (for new features):

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen, waitFor } from '@testing-library/react';
import { renderJourney } from '@vitest-harness/journey/render-journey';
import { seedSupabaseMock, resetSupabaseMock } from '@vitest-harness/mocks/supabase-scenario';

describe('Feature Journey', () => {
  beforeEach(() => {
    resetSupabaseMock();
    seedSupabaseMock({ /* fixture data */ });
  });

  it('allows user to perform action', async () => {
    const user = userEvent.setup();
    renderJourney({ persona: 'admin', route: '/dashboard/feature' });

    await user.click(await screen.findByRole('button', { name: /action/i }));

    expect(await screen.findByText(/success/i)).toBeInTheDocument();
  });
});
```

### Documentation

Follow these documentation rules:

- Add JSDoc comments for public APIs
- Update relevant docs in `docs/` for major changes
- Include inline comments for complex logic
- Reference architecture docs when applicable

## Change management policy

**CRITICAL**: All code changes to EquipQR must follow this Change Management Policy to ensure security, quality, and compliance.

### Requirements

Every change must meet the following requirements:

1. **All Changes Require Pull Requests**
   - No direct commits to `main` (except emergency hotfixes with post-merge review)
   - All changes must go through a Pull Request (PR) workflow
   - PRs must be created from feature branches (`feat/`, `fix/`, and so on)

2. **Pull Request Approval Required**
   - At least **one maintainer approval** is required before merging
   - PRs cannot be merged by the author without approval
   - Maintainers must review code for:
     - Security implications (RLS policies, authentication, authorization)
     - Code quality and adherence to standards
     - Test coverage
     - Documentation updates

3. **CI/CD Checks Must Pass**
   - All CI checks must pass before merge:
     - Linting (ESLint)
     - Type checking (TypeScript)
     - Unit tests with coverage thresholds
     - Build validation
     - Security scans (npm audit)

4. **Database Changes**
   - All database migrations must be reviewed for:
     - RLS policy correctness
     - Performance implications
     - Data migration safety
   - Migrations must be idempotent and reversible (where possible)

5. **Security Review**
   - Changes affecting authentication, authorization, or data access require security review
   - RLS policy changes must be verified for tenant isolation
   - New API endpoints must have proper authentication and authorization

6. **Documentation**
   - Code changes that affect user-facing features require documentation updates
   - API changes require API documentation updates
   - Breaking changes require migration guides

### Emergency hotfixes

In rare cases, emergency hotfixes may bypass normal PR approval:
- Only for critical production issues (security vulnerabilities, data loss, service outages)
- Must be followed by immediate post-merge review
- Must include explanation of why normal process was bypassed
- Must be documented in the PR description

### Enforcement

The following mechanisms enforce the policy:

- GitHub branch protection rules enforce these policies
- Automated CI/CD pipelines block merges that don't meet requirements
- Manual review by maintainers ensures compliance

## Pull request guidelines

### Before submitting

Confirm every item before you submit a pull request:

- [ ] Code follows the style guidelines
- [ ] Tests pass (`npm run test`)
- [ ] Linting passes (`npm run lint`)
- [ ] Type checking passes (`npm run type-check`)
- [ ] Build succeeds (`npm run build`)
- [ ] Documentation updated if needed

### PR structure

**Title**: Use conventional commit format:
- `feat: add equipment photo upload`
- `fix: resolve work order assignment bug`
- `docs: update API reference`
- `refactor: simplify auth context`
- `chore: refresh dependency lockfile`

**Description**: Include:
- Summary of changes
- Related issue(s): `Fixes #123`, `Relates to #456`
- Testing performed
- Screenshots for UI changes
- Breaking changes (if any)
- For a stack layer: position (`Stack: 2 of 3`), the PR it depends on, and the next PR. Closing keywords belong on the layer that finishes the issue.
- Migration steps (if any)

### Size guidelines

Follow these size guidelines:

- Keep PRs focused and small (<500 lines changed)
- Break large features into multiple PRs
- Separate refactoring from feature changes
- One concern per PR

### Review process

A pull request moves through the following review stages:

1. Create PR from a feature branch to `preview`
2. CI checks run automatically
3. Address any failing checks
4. Request review from maintainers
5. Make requested changes
6. Maintainer approves and merges to `preview` (`preview.equipqr.app` updates)
7. Promote via `preview` → `main` / `/release` when shipping; **Production Release Readiness** runs migrations, schema drift, and **`vercel promote`**
8. Version tags are created automatically when `package.json` changes on `main`

### Merge strategy

Use the following merge strategies:

- **Squash and merge** for feature PRs (clean history)

---

## Questions?

If you have questions about contributing, feel free to:
- Open a GitHub Discussion
- Create an issue tagged `question`
- Email [nicholas.king@columbiacloudworks.com](mailto:nicholas.king@columbiacloudworks.com)

Thank you for contributing to EquipQR.
