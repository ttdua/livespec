## Design Summary

`repo-scaffold` creates the Bun monorepo that every other livespec workbench change builds on (issue ttdua/livespec#2, Wave 0, module `foundation`). It provides the workspace layout, the one quality script and the CI job; it ships no domain code, no database and no adapter.

Scope, out of scope and acceptance criteria are taken as settled from the issue and from [30-platform.md › 1. Tech stack](../../../docs/design/workbench/30-platform.md#1-tech-stack) and [00-overview.md › Constraints](../../../docs/design/workbench/00-overview.md#constraints). The issue lists no open questions; this brainstorm confirms the design.

- **Intent:** later changes (`adapter-bun-fork`, `sqlite-store`, `domain-contracts`, and everything after) start from one agreed layout, one command that says "green", and CI that enforces it on every pull request.
- **Goals:**
  - Bun workspace with `apps/web` (SvelteKit 3, Svelte 5 runes, remote functions and async enabled, config in `vite.config.ts`) and `packages/*`.
  - TypeScript strict everywhere; `#lib` import alias in the web app.
  - `bun test` for packages; oxlint and oxfmt; a single `bun run check` covering typecheck, lint, format check and tests.
  - GitHub Actions running `bun run check` on pull requests and on `main`.
  - Root `AGENTS.md` (commands and conventions) and `.gitignore`.
  - One sample package with one test, and one sample web route that builds.
  - Bun ≥ 1.4, SvelteKit 3 and Svelte 5 pinned in the lockfile.
- **Non-goals:** the adapter fork, any database, any domain code, UI kit (shadcn-svelte/Tailwind), Playwright/e2e setup.
- **Anti-goals:** a scaffold that only passes on the author's machine (it must pass on a clean clone and in CI); a second package manager or a second lint/format toolchain; placeholder code that later changes have to delete before they can start.
- **Constraints:** macOS and Linux; Bun only (`bun`, `bunx`); code, docs and commits in English; coding standards `coding-standards`, `ddd-standards`, `svelte-coding-standards`.
- **Existing work:** the repo holds only `docs/`, `openspec/` and the Bun scripts in `scripts/design/`. No living spec exists yet, so this change alters no specified requirement.

## Alternatives Considered

### Alternative A: Generate the app with the official `sv create` CLI, then trim
- **Approach**: run `bunx sv create apps/web`, keep what fits, delete the rest, then add the workspace and tooling around it.
- **Pros**: fastest start; follows upstream defaults.
- **Cons**: the generator pulls in its own lint/format/test choices (ESLint, Prettier, Vitest) that conflict with oxlint, oxfmt and `bun test`; output varies by CLI version, so the result is harder to review.
- **Why not chosen**: more to remove than to keep, and the tooling it adds contradicts settled decisions.

### Alternative B: Per-package tooling (each workspace owns its own lint/format/test config and scripts)
- **Approach**: every workspace has its own `check` script; the root script fans out with `bun run --filter '*' check`.
- **Pros**: packages are self-contained.
- **Cons**: config duplicated across ~30 future packages; drift between them; slower CI.
- **Why not chosen**: the workbench is one product in one repo; one root config is cheaper to keep consistent.

### Alternative C: Hand-written minimal scaffold with root-owned tooling (chosen)
- **Approach**: write the few files by hand: root `package.json` with workspaces and scripts, root oxlint/oxfmt config, a shared strict `tsconfig` base, `apps/web` with the minimal SvelteKit 3 files, one sample package, CI workflow, `AGENTS.md`, `.gitignore`.
- **Pros**: every file is intentional and reviewable; matches the settled tooling exactly; later changes add a package by copying the sample.
- **Cons**: more files written by hand than with a generator.
- **Why not chosen**: n/a (chosen).

## Agreed Approach

Alternative C. It is the only option that lands exactly on the settled tooling (Bun, oxlint, oxfmt, `bun test`, SvelteKit 3 config in `vite.config.ts`) without generating and then deleting conflicting files, and root-owned tooling keeps one source of truth for every later change.

## Key Decisions

- Settled by the issue and not reopened: workspace shape, strict TypeScript, `#lib`, `bun test`, oxlint, oxfmt, one `bun run check`, CI on pull requests and `main`, root `AGENTS.md` and `.gitignore`, adapter/database/domain out of scope.
- My call: `bun run check` also builds the web app, so the acceptance criterion "one sample web route builds" is enforced by the same command and by CI, not by a separate manual step. Reason: a route that only builds when someone remembers to try it is not enforced.
- My call: lint and format cover the whole repository, including the existing `scripts/design/*.ts`, which get formatted once in this change. Reason: one rule for every TypeScript file; no ignore list to maintain.
- My call: the sample package is a neutral placeholder, not domain code, so `domain-contracts` owns the first real package. Reason: the issue rules out domain code here.
- No dependency on other changes: nothing here needs the ports or in-memory fakes of `domain-contracts`.

## Open Questions

None.
