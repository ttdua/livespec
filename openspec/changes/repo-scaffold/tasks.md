## 1. Root workspace, tooling and sample package

Blocked by: none

- [x] 1.1 Add repository invariant tests in `tests/repo/` (Bun version declared, exact versions, Bun-only lockfile, `.gitignore` entries, format scope) and see them fail
- [x] 1.2 Add root `package.json` (workspaces `apps/*` and `packages/*`, `packageManager`, `engines`), `.gitignore`, and exact-pinned dev dependencies (`typescript`, `@types/bun`, `oxlint`, `oxfmt`), producing `bun.lock`
- [x] 1.3 Add root strict `tsconfig.json` covering `packages/*/src` and `tests/`, `.oxlintrc.json` and `.oxfmtrc.json` (ignoring `docs/` and `openspec/`)
- [x] 1.4 Add `packages/sample` (`@livespec/sample`) with one pure function and its `bun test` test, written test first
- [x] 1.5 Add `LICENSE.md` (required notice + PolyForm Strict 1.0.0 verbatim), the `license` field in every manifest and a License section in `README.md`, test first (`tests/repo/license.test.ts`)
- [x] 1.6 Add root scripts `typecheck`, `lint`, `format`, `format:check` and `test`; format `scripts/design/*.ts` once; all invariant tests pass

## 2. Web application

Blocked by: 1

- [x] 2.1 Add a test in `tests/repo/` that `apps/web` has `vite.config.ts`, no `svelte.config.*`, and the `#lib` imports mapping; see it fail
- [x] 2.2 Add `apps/web` (`@livespec/web`): `package.json` with `#lib` imports and exact-pinned SvelteKit 3, Svelte 5, Vite 8, `@sveltejs/vite-plugin-svelte`, `svelte-check`; `vite.config.ts` enabling runes, async and remote functions; `tsconfig.json` extending `$app/tsconfig`; `src/app.html`
- [x] 2.3 Add the sample route `/` reading a remote `query` that uses a `#lib` helper; add workspace scripts `build`, `preview` and `typecheck` (`svelte-check --fail-on-warnings`)
- [x] 2.4 Extend the root `typecheck` to include the web app and add root `build`; confirm `/` renders the remote value from the built app

## 3. Quality command, CI and conventions

Blocked by: 1, 2

- [ ] 3.1 Add tests in `tests/repo/` for the `check` script order, the CI workflow triggers and commands, and the required `AGENTS.md` content; see them fail
- [ ] 3.2 Add root `check` script running typecheck, lint, format check, test and build in order, stopping at the first failure
- [ ] 3.3 Add `.github/workflows/ci.yml` running `bun install --frozen-lockfile` and `bun run check` on pull requests and pushes to `main`, with the Bun version from `package.json`
- [ ] 3.4 Add root `AGENTS.md` (commands, layout, adding a package, conventions, expected `adapter_missing` warning)
- [ ] 3.5 Verify every failure gate by hand (type error, Svelte warning, lint error, unformatted file, failing test, lockfile drift), commit, then run `bun install && bun run check` on a fresh clone
