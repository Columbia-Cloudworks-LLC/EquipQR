# Support

Get help with **EquipQR** — the fleet equipment management platform from Columbia Cloudworks LLC.

## Overview

EquipQR helps organizations track equipment, manage work orders, and coordinate maintenance teams. This document explains how to get support, where to report issues, and where to find answers.

---

## Getting help

### 1. Check the documentation first

Many questions are answered in the project docs:

| Need | Resource |
| ---- | -------- |
| **Setup & configuration** | [Setup Guide](./docs/engineering/how-to/set-up-developer-environment.md) |
| **Something’s broken** | [Troubleshooting Guide](./docs/engineering/how-to/troubleshoot-local-development.md) |
| **Developer onboarding** | [Developer Onboarding](./docs/engineering/tutorials/developer-onboarding.md) |
| **Architecture & API** | [Architecture](./docs/engineering/concepts/architecture.md), [API Reference](./docs/engineering/reference/api-reference.md) |
| **Deployment & ops** | [Deployment](./docs/operations/how-to/deploy-equipqr.md), [Migrations](./docs/engineering/how-to/write-database-migrations.md), [CI/CD](./docs/operations/reference/ci-cd-pipeline.md) |
| **Full doc index** | [Documentation README](docs/README.md) |

### 2. Run quick diagnostics

If the app won’t start or behaves oddly, run:

```bash
npm run type-check
npm run lint
npm run test
npm run build
```

See the [Troubleshooting Guide](./docs/engineering/how-to/troubleshoot-local-development.md) for environment checks, Supabase connection issues, and common errors.

---

## Reporting issues

The project uses **GitHub Issues** for bugs, feature requests, and general questions.

### Before you report

Before you report an issue, complete the following checks:

1. **Search existing issues** to avoid duplicates.
2. **Use the latest version** (check the app footer or `package.json`).
3. **Skim the docs** above — your answer may already be there.

### How to report

Report each kind of issue as follows:

- **Bugs**: [Open an issue](https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/new) with a clear summary, steps to reproduce, expected vs actual behavior, and your environment (browser/OS, EquipQR version, role).
- **Feature requests**: Same link; describe the use case, proposed solution, and who it helps.
- **Questions**: Open an issue and add the `question` label, or use [GitHub Discussions](https://github.com/Columbia-Cloudworks-LLC/EquipQR/discussions) if you prefer.

Detailed templates and labels (for example, `bug`, `enhancement`, `documentation`) are in [CONTRIBUTING.md – Reporting Issues](CONTRIBUTING.md#reporting-issues).

---

## Customer support

If you’re an **EquipQR customer** (for example, production or pilot) and need direct support:

- **Email:** [nicholas.king@columbiacloudworks.com](mailto:nicholas.king@columbiacloudworks.com)

Please include:

- Your organization name  
- Short description of the issue or request  
- Any error messages or screenshots  
- Urgency (for example, critical, high, normal, low)

---

## Contributing

To contribute code or docs:

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for branching, PRs, and coding guidelines.
- Use [GitHub Pull Requests](https://github.com/Columbia-Cloudworks-LLC/EquipQR/pulls) for changes.

---

## External resources

The following external pages document the main dependencies:

- [Supabase Documentation](https://supabase.com/docs)
- [React Documentation](https://react.dev)
- [TypeScript Handbook](https://www.typescriptlang.org/docs)
- [Tailwind CSS](https://tailwindcss.com/docs)

---

**EquipQR** · [Columbia Cloudworks LLC](https://columbiacloudworks.com) · [Repository](https://github.com/Columbia-Cloudworks-LLC/EquipQR)
