# CeramiSys ERP — Monorepo Architecture

## Current workspace

| Project | Location | Responsibility |
|---|---|---|
| Desktop | `apps/desktop/` | Offline-first Electron/React ERP/POS, SQLite, LAN sync and printing |
| Central API | `apps/central-api/` | Licensing, tenancy, platform administration and cloud relay |
| Sync API | `apps/sync-api/` | Serverless sync endpoint |
| Shared packages | `packages/*/` | Validated config, contracts and pure domain rules |

The root uses npm workspaces and Nx. See
[`architecture/monorepo-workspaces.md`](./architecture/monorepo-workspaces.md)
for the directory map, environment policy, tests, generated files and affected
CI workflow.

## Extracted packages

- `@ceramisys/config`: runtime environment schemas and parsers; server-only
  values are separate from renderer-safe values.
- `@ceramisys/contracts`: canonical shared platform permission catalog.
- `@ceramisys/api-client`: central API origin, route and header validation;
  Electron injects the generated route definitions.
- `@ceramisys/domain`: pure password-policy rules.
- `@ceramisys/domain-restaurant`: pure restaurant money, bill adjustment and
  time-pricing rules.

These packages are private workspace dependencies. Their supported surface is
the package root export; do not import private source paths.

## Layering policy

New code follows feature-first organization with explicit presentation,
application/domain, data-adapter and DTO/schema responsibilities. Presentation
calls use cases; domain depends on ports/contracts; data adapters implement
those ports; application composition roots wire concrete dependencies.
Applications do not import one another, and features do not import another
feature's internal files.

The desktop application still contains legacy feature code in its existing
`src/pages/`, `src/services/` and `src/database/` structure. The extracted
packages establish the pattern for incremental migration; they do not mean
every existing feature has already been split into an independently checked
Nx project.

## Runtime configuration

Only the app composition root parses environment variables using
`@ceramisys/config`; application services and domain rules receive validated
configuration rather than reading `process.env`. `VITE_*` values are
client-safe only after validation. Signing material, passwords and tokens
remain server/main-process only.

## Generated files and tests

Permission catalog and central-route allowlist outputs are committed generated
files; update their source and run the documented generators. Build output,
local databases, `.env*` secrets and `.nx/` cache are not committed.

Unit and integration tests remain near their owning package/application.
Playwright E2E tests are under `apps/desktop/e2e/`. CI runs Nx affected
`check,e2e` targets against the PR/push comparison range.

## Module boundaries (lint-enforced)

- `@nx/eslint-plugin` (`enforce-module-boundaries`) was evaluated and **deferred**:
  its `tslib` peer fails under this repo's hoisted install. Equivalent inline
  ESLint rules enforce the same invariants with zero new dependencies:
  - Root `eslint.config.mjs` → `packages/**`: no `process.env`/`localStorage`
    in shared packages; `@ceramisys/domain` may import only `@ceramisys/config`
    among workspace packages; `@ceramisys/config` imports no workspace package.
    Wired as Nx `lint` targets on both packages (`nx run-many -t lint`).
  - `apps/desktop/eslint.config.mjs` → `electron/**`: no direct
    `process.env.FOO` outside `electron/env.js` (OS vars `APPIMAGE`/`SystemRoot`
    and the `.env.local` loader's computed access are exempt).

## Releases

Applications release independently. Shared packages are currently private and
are not published. If a package becomes public, version it independently with
SemVer and a changelog; breaking changes require updating all consumers and
contracts together.
