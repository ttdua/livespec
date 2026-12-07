## Why

Every livespec workbench change after this one needs a shared place to put code, one command that says the tree is healthy, and CI that enforces it. Today the repository holds only design docs and a few Bun scripts, so `adapter-bun-fork`, `sqlite-store` and `domain-contracts` (Wave 1) cannot start. Settling the layout and the quality gate once avoids each change inventing its own.

## What Changes

- Add a Bun workspace at the repository root with `apps/web` and `packages/*`, Bun pinned to ≥ 1.4.
- Add `apps/web`: a SvelteKit 3 app on Svelte 5 (runes, async, remote functions), configured in `vite.config.ts`, with the `#lib` import alias and one sample route that builds.
- Add one sample package under `packages/` with one `bun test` test.
- Add strict TypeScript, oxlint and oxfmt configuration owned by the root.
- Add a root `bun run check` script that runs typecheck, lint, format check, tests and the web build, failing on the first failure.
- Add a GitHub Actions workflow running `bun run check` on pull requests and on pushes to `main`.
- Add a root `AGENTS.md` (commands and conventions) and `.gitignore`.
- Add the project license: `LICENSE.md` with the PolyForm Strict License 1.0.0 (personal and other noncommercial use only; no commercial use, no distribution, no changes or derived works), referenced from every `package.json` and from `README.md`. Requested by the owner at the plan gate; the owner plans to open-source the project later under a different license.
- Format the existing `scripts/design/*.ts` once so the new format check passes.

## Capabilities

### New Capabilities
- `repo-scaffold`: workspace layout, the `bun run check` quality gate, the CI workflow and the contributor conventions every later change relies on.

### Modified Capabilities
- None.

## Impact

- New root files: `package.json`, `bun.lock`, `tsconfig.json`, oxlint and oxfmt config, `.gitignore`, `AGENTS.md`, `LICENSE.md`, `.github/workflows/ci.yml`.
- `README.md`: a License section.
- Legal: the repository becomes source-available, not open source; outside use is limited to the PolyForm Strict terms.
- New workspaces: `apps/web`, `packages/sample`.
- New dev dependencies: SvelteKit 3, Svelte 5, Vite 8, `@sveltejs/vite-plugin-svelte`, TypeScript, `svelte-check`, oxlint, oxfmt, `@types/bun`.
- `scripts/design/*.ts`: formatting only, no behaviour change.
- Out of scope: the adapter fork, any database, any domain code, UI kit, browser tests.
