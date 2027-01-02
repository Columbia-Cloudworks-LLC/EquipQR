---
name: git-and-deploy
description: Git branching train, PR creation conventions with gh CLI, and deployment stages for EquipQR.
---

# Git and deploy workflow

EquipQR uses a single-developer **feat → preview → main** train.

## 1. Branch strategy

The repository uses the following branches:

| Branch | Purpose | Base | Deployment |
| :--- | :--- | :--- | :--- |
| `preview` | Integration train | `main` | `preview.equipqr.app` |
| `feat/*`, `fix/*` | Work branches | `preview` | Commit-specific Vercel preview URL |
| `main` | Production source of truth | - | `equipqr.app` (promoted from `preview`) |

## 2. Day-to-day development loop

### Default work mode: Local iteration
Default is **local-iterate** (`docs/operations/concepts/git-and-deploy.md`). Stay on the current checkout. Do NOT create a branch, spawn a worktree, push, or open a PR until the user explicitly requests to publish or land the change.

### Publishing (when explicitly requested)
When the user explicitly authorizes publishing:

#### Step 1: Create work branch
```bash
git fetch origin preview
git switch -c feat/<short-name> origin/preview
```

#### Step 2: Verify locally
```bash
npm run type-check
npm run lint:all
npm test
```

#### Step 3: Open pull request
Target `preview` by default:
```bash
gh pr create --base preview --title "feat(scope): concise description" --body "Closes #<issue_number>"
```

### Promote to production
Production promotes happen from `preview` to `main` when ready to release:
1. Open PR `preview` → `main` with version bump in `package.json` and updated `CHANGELOG.md`.
2. Once merged, CI tags and deploys to production.
