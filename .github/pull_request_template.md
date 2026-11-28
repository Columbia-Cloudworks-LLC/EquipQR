## Summary

<!-- Briefly describe what this PR does (1-3 sentences). Focus on the "why" not just the "what". -->

## Type of change

<!-- Mark the relevant option with [x] -->

Select every type that applies:

- [ ] 🐛 Bug fix (non-breaking change that fixes an issue)
- [ ] ✨ New feature (non-breaking change that adds functionality)
- [ ] 💥 Breaking change (fix or feature that would cause existing functionality to change)
- [ ] 📝 Documentation update
- [ ] ♻️ Refactor (no functional changes)
- [ ] 🎨 Style/UI changes
- [ ] 🧪 Test updates
- [ ] 🔧 Chore (build, CI, dependencies)

## Related Issues

<!-- Link any related issues using "Fixes #123" or "Relates to #456" -->

## Changes made

<!-- List the key changes in this PR -->

- 
- 
- 

## Screenshots and videos

**Required for product/runtime PRs:** local-stack screenshots plus a short animated capture, posted with `bash dev/linux/pr-evidence.sh publish --flow <slug> --pr <number>` (needs only `gh auth`). The command posts or updates the `<!-- pr-visual-evidence:<slug> -->` PR comment; link it here or paste `tmp/pr-evidence/<slug>/evidence-markdown.md`.

**No UI change?** Write `N/A – no UI change` and give other proof (tests, RPC output, logs) under Testing.

<details open>
<summary>📸 Visual evidence (local dev stack)</summary>

<!-- Agent: capture → review → publish, see e2e/pr-evidence/README.md -->

</details>

## Testing

### Test plan

<!-- Describe how you tested these changes -->

Select every item that you completed:

- [ ] Tested locally in development
- [ ] Tested on mobile/responsive views (if applicable)
- [ ] Added/updated unit tests
- [ ] Tested multi-tenancy (different organizations)

### Test commands run

```bash
npm run lint       # ✅ / ❌
npm run type-check # ✅ / ❌
npm run test       # ✅ / ❌
npm run build      # ✅ / ❌
```

## Pre-submission checklist

<!-- Ensure all items are checked before requesting review -->

Confirm every item before you request a review:

- [ ] Code follows the project's [coding standards](../CONTRIBUTING.md#coding-guidelines)
- [ ] No `any` types introduced (use `unknown` if needed)
- [ ] All queries filter by `organization_id` for multi-tenancy
- [ ] RLS policies are respected (no bypassing)
- [ ] No new ESLint warnings or errors
- [ ] No new TypeScript errors
- [ ] Build succeeds without errors
- [ ] Documentation updated (if needed)
- [ ] No sensitive data or secrets in code

## Breaking changes

<!-- If this is a breaking change, describe the impact and migration steps -->

<details>
<summary>⚠️ Breaking Changes & Migration</summary>

N/A

</details>

## Additional notes

<!-- Any other context reviewers should know about -->

---

<details>
<summary>📋 Reviewer Guidelines</summary>

Reviewers check the following points:

- Verify CI checks pass (lint, type-check, tests, security, build)
- Check for proper error handling and user feedback (toasts)
- Ensure components use existing UI primitives from `src/components/ui/`
- Confirm queries use TanStack Query patterns with proper cache keys
- Validate multi-tenancy: all data access includes `organization_id` filter
- For UI changes, validate alignment with design standards in `docs/engineering/reference/coding-standards.md`
- For UI changes, verify mobile technician usability and light/dark readability parity

</details>
