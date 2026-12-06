# AGENTS.md

Guide for coding agents and contributors working in the livespec monorepo (a Bun workspace for the livespec workbench).

## Commands

- `bun install`: install from the lockfile (use `bun install --frozen-lockfile` in CI)
- `bun run check`: the full gate, stops at the first failing step:
  1. `bun run typecheck`: root `tsc` plus `svelte-check` for `apps/web`
  2. `bun run lint`: `oxlint --deny-warnings`
  3. `bun run format:check`: `oxfmt --check`
  4. `bun run test`: `bun test`
  5. `bun run build`: web app build
- `bun run format`: write formatting with `oxfmt`
- `bun run --filter @livespec/web dev`: start the web app dev server

## Layout

- `apps/web`: SvelteKit 3 web app (`@livespec/web`)
- `packages/*`: shared packages (`@livespec/<name>`), source in `src/`
- `tests/repo`: repository invariant tests (manifests, CI, license, conventions)
- `scripts/design`: design helper scripts; not type-checked

## Adding a package

1. Copy `packages/sample` to `packages/<name>`.
2. Rename it to `@livespec/<name>` in `package.json`.
3. Run `bun install`.
4. Add dependencies with `bun add -E <pkg>` (exact versions).

## Conventions

- Bun only: use `bun`/`bunx`; no npm, pnpm or yarn; the only lockfile is `bun.lock`.
- English for code, docs, comments and commits.
- Follow the `coding-standards` skill; use `ddd-standards` for business logic and `svelte-coding-standards` for Svelte code.
- TDD: write the failing test first.
- Pin exact versions; no ranges.
- Use `#lib` imports instead of `$lib` in `apps/web`.
- The `adapter_missing` build warning is expected until `adapter-bun-fork` lands.
- License: PolyForm Strict 1.0.0 (`LICENSE.md`); every `package.json` uses `"license": "SEE LICENSE IN LICENSE.md"`.
