<div align="center">

# <a href="https://equipqr.app">EquipQR</a>

<a href="https://equipqr.app"><img src="public/images/brand/icons/EquipQR-Icon-Purple-Medium.png" alt="EquipQR logo" width="150" /></a>

![React](https://img.shields.io/badge/react-%2320232a.svg?style=for-the-badge&logo=react&logoColor=%2361DAFB)
![TypeScript](https://img.shields.io/badge/typescript-%23007ACC.svg?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/vite-%23646CFF.svg?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/tailwindcss-%2338B2AC.svg?style=for-the-badge&logo=tailwind-css&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-%2344a833.svg?style=for-the-badge&logo=vitest&logoColor=white)

![Proprietary license](https://img.shields.io/badge/license-Proprietary-lightgrey?style=for-the-badge)

</div>

---

## Overview

EquipQR is a work order app for heavy equipment repair shops. Each piece of equipment carries a QR code that opens its record. The app runs on React and Supabase.

The current version number lives in `package.json`, and `CHANGELOG.md` lists the changes in each release.

## Key features

EquipQR provides the following features:

* QR codes that open equipment records.
* Work orders that you create, assign, and track.
* A fleet map that shows equipment locations on Google Maps.
* Organization roles and team roles that control who sees and changes each record.
* Live updates through Supabase Realtime.
* A public privacy request form at `/privacy-request`, with a case workflow for data subject requests.
* A per-person "Limit sensitive personal information" setting that the scan and location flows honor.
* A public right-to-repair statement at `/right-to-repair`.
* A public release notes page at `/releases`, built from `CHANGELOG.md`.

## Documentation

The [documentation map](./docs/README.md) lists every page. Start with the page that matches your goal:

| Goal | Page |
| --- | --- |
| Use EquipQR | [Help Center](./docs/product/index.md), published at `equipqr.info` |
| Set up a development environment | [Developer onboarding](./docs/engineering/tutorials/developer-onboarding.md) |
| Understand the system | [Architecture](./docs/engineering/concepts/architecture.md) |
| Look up roles and permissions | [Permissions](./docs/product/reference/permissions.md) |
| Change the database | [Write database migrations](./docs/engineering/how-to/write-database-migrations.md) |
| Branch, release, and deploy | [Git and deploy](./docs/operations/concepts/git-and-deploy.md) |
| Contribute a change | [Contributing guide](./CONTRIBUTING.md) |
| Write documentation | [Documentation style guide](./docs/engineering/reference/documentation-style-guide.md) |

## Quick start

To run EquipQR on your machine, complete the following steps:

1. Install Docker and a Node.js version that satisfies `engines.node` in `package.json`.
2. Clone the repository, and install the dependencies with npm:

    ```bash
    git clone https://github.com/Columbia-Cloudworks-LLC/EquipQR
    cd EquipQR
    npm ci
    ```

3. Start the full local stack, which includes Supabase, the Edge Functions, and the Vite development server:

    ```bash
    npm run dev
    ```

4. To stop the stack, run the stop command:

    ```bash
    npm run dev:stop
    ```

The start command writes the local Supabase URL and key for you, so core development needs no shared credentials. On Windows, `dev\equipqr.bat start` runs the same stack through WSL2.

The install downloads the `xlsx` package from `cdn.sheetjs.com`, not from the npm registry. Make sure that your network policy allows that host.

## External services

The core app needs only the local Supabase stack. Each optional feature needs its own external service:

| Feature | Service |
| --- | --- |
| Invitation emails | Resend |
| Google sign-in | A Google OAuth app, configured as a Supabase Auth provider |
| Directory sync and Google Drive export | Google Workspace, with a Google Cloud OAuth client |
| Invoice export | QuickBooks Online, with an Intuit developer app |
| Fleet map | Google Maps |
| Bot protection on signup and privacy requests | hCaptcha |
| Push notifications | Web Push, with Voluntary Application Server Identification (VAPID) keys |

The file `.env.example` names every environment variable. Deployed configuration lives only in GitHub Environments. See [agent secrets and access](./docs/operations/reference/agent-secrets-and-access.md).

## Checks

Run the following commands before you open a pull request:

| Check | Command |
| --- | --- |
| Type check | `npm run type-check` |
| Lint, including the documentation style rules | `npm run lint:all` |
| Unit and component tests | `npm test` |
| Tests with a coverage report | `npm run test:coverage` |

## License

Copyright © 2025 <a href="https://columbiacloudworks.com">Columbia Cloudworks LLC</a>. All rights reserved.
