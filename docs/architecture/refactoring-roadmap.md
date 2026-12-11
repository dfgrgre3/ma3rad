# Project Refactoring Roadmap

## Objective

Improve maintainability, reduce duplicated logic, and make performance and
behavior changes measurable across the React/Vite application, Electron shell,
central server, sync server, and database layer. Refactor incrementally while
keeping current routes, persisted data, permissions, and public service
contracts compatible.

The repository already has domain-oriented areas. The goal is to strengthen
those boundaries and replace oversized or mechanically split modules with
responsibility-named modules, not to move every file for its own sake.

## Baseline observations

- The renderer is organized under `src/pages`, `src/services/domains`,
  `src/components`, and `src/database`; backend and desktop code live in
  separate top-level areas.
- Many modules are split into numbered `Part` files, while several services
  and server routes remain very large. File size alone is a triage signal, not
  proof that a module should be split.
- `docs/architecture/migration-map.json` records path migrations; it is not a
  target architecture or a mandate for another bulk move.
- TypeScript checks are available through `npm run typecheck`. Domain tests
  are run with the repository's existing Node test setup.

## Delivery stages

### 0. Protect the baseline

- Record the existing worktree state and do not overwrite or reset unrelated
  local changes.
- Run type checks and the narrowest relevant tests before changing a domain.
- For performance-sensitive work, capture a reproducible before measurement
  before claiming an improvement.

### 1. Complete active extractions

- Finish any in-progress page and service extractions before starting another
  large refactor in the same area.
- Keep existing public exports and call sites stable; make the page or service
  facade delegate to responsibility-focused modules.
- Add or update focused tests for behavior that moves or changes.

### 2. Establish feature-level renderer boundaries

- Keep route ownership, page state, view components, and data access close to
  their business feature.
- Extract reusable UI only when there are actual shared consumers; avoid
  creating generic abstractions for one-off behavior.
- Keep permission checks, loading/error states, and route behavior unchanged.

### 3. Decompose domain services

- Work one business domain at a time, beginning with high-change/high-risk
  services identified by tests and usage rather than file size alone.
- Replace `PartNN`-style implementation files with modules named for a
  responsibility (for example, queries, lifecycle, reporting, or policy).
- Keep a stable facade where callers rely on an existing service API. Remove
  duplicated rules only after confirming the sources have the same semantics.

### 4. Clarify server and desktop boundaries

- Separate central-server route registration, request validation, business
  operations, and persistence without changing API or authorization behavior.
- Keep Electron main-process lifecycle and IPC concerns separate from domain
  logic; retain explicit IPC validation and security checks.
- Apply the same measured, test-gated approach to the sync server and database
  migration registry.

### 5. Measure and consolidate

- Compare before/after performance for any optimization and retain a regression
  test where the measurement is deterministic.
- Run the focused suite after each slice and the broader project checks at
  integration milestones.
- Remove obsolete compatibility wrappers only after imports, packaged builds,
  and tests show they are no longer needed.

## Completion gate for each slice

1. The affected domain's behavior and public interfaces are unchanged unless
   an intentional behavior change is separately specified.
2. Focused tests pass, including relevant authorization, persistence, and
   migration tests.
3. `npm run typecheck` passes; run the applicable lint and build checks when
   the touched files or bundling boundaries require them.
4. No unrelated worktree changes are overwritten, and the change is small
   enough to review and revert independently.
