## Context

The repository has `docs/`, `openspec/` and six Bun scripts in `scripts/design/`; there is no `package.json`, lockfile or CI. The tech stack is fixed by [30-platform.md › 1. Tech stack](../../../docs/design/workbench/30-platform.md#1-tech-stack). A throwaway spike outside the repository (Bun 1.4.5, SvelteKit 3.5.0, Svelte 5.60.2, Vite 8.4.1, TypeScript 6.0.3, svelte-check 4.7.9, oxlint 1.96.0, oxfmt 0.81.0) confirmed that the combination below builds, type-checks and tests.

## Goals / Non-Goals

**Goals:**
- One root-owned toolchain and one `bun run check` that is the same locally and in CI.
- A layout that later changes extend by adding a workspace, without editing tooling.

**Non-Goals:**
- Adapter selection (the app builds without one; `adapter-bun-fork` adds it).
- Database, domain code, UI kit, browser tests.

## Decisions

### D1. Root-owned tooling, one `check` script
The root `package.json` owns `typecheck`, `lint`, `format`, `format:check`, `test`, `build` and `check`. `check` runs `typecheck → lint → format:check → test → build` in sequence and stops on the first failure. Per-workspace scripts exist only where a tool must run inside the workspace (`apps/web`: `build`, `typecheck`), and the root calls them with `bun run --filter`.
- Why: one place to change tooling; CI runs exactly what contributors run.
- Alternative: a `check` per workspace fanned out with `--filter '*'`; rejected in brainstorm (config drift).

### D2. Exact version pins
Every dev dependency is pinned exactly (`bun add -d -E`) and `bun.lock` is committed. The root `package.json` sets `"packageManager": "bun@1.4.5"` and `"engines": { "bun": ">=1.4" }`; CI reads the Bun version from `package.json`.
- Why: the lockfile pins SvelteKit 3 and Svelte 5 (acceptance criterion). A lockfile cannot pin the Bun binary, so the acceptance criterion's "Bun ≥ 1.4 pinned" is met by `packageManager` + `engines` next to the lockfile (assumption recorded here; the intent, a reproducible Bun version, is unchanged).

### D3. TypeScript 6, not 7
TypeScript is pinned to 6.0.x.
- Why: `svelte-check` 4.7.9 accepts only TypeScript `^5 || ^6`; SvelteKit 3 accepts `^6 || ^7.1`. 6.0.x is the only line both accept. Move to 7 when `svelte-check` supports it.

### D4. Two TypeScript projects
- Root `tsconfig.json`: strict base (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `moduleResolution: bundler`, `allowImportingTsExtensions`, `noEmit`, `types: ["bun"]`) covering `packages/*/src` and the repository tests in `tests/`; checked with `tsc -p .`.
- `scripts/design/*.ts` are excluded from typecheck (still linted and formatted). They are one-off design-publishing scripts, not product code, and fail strict mode today (redeclared top-level names across files, unchecked `process.argv`); fixing them is unrelated to this change. A later change that turns them into product code brings them under typecheck.
- `apps/web/tsconfig.json`: `"extends": "$app/tsconfig"` (SvelteKit 3 requires this form; extending `.svelte-kit/tsconfig.json` fails the build with `tsconfig_extends_missing`), adds `strict` and `noUncheckedIndexedAccess`; checked with `svelte-check --fail-on-warnings`.
- Why: SvelteKit generates and owns the web app's base config; packages and scripts need a plain Bun config.

### D5. SvelteKit 3 configuration
`apps/web/vite.config.ts` passes all options to `sveltekit({...})`: `compilerOptions: { runes: true, experimental: { async: true } }` and `experimental: { remoteFunctions: true }`. No `svelte.config.js` (SvelteKit 3 no longer reads it). No adapter; the build emits the `adapter_missing` warning, which is expected until `adapter-bun-fork`.
- `#lib` is a Node subpath import in `apps/web/package.json`: `"#lib": "./src/lib/index.ts"` and `"#lib/*": "./src/lib/*"`.

### D6. Sample route uses the stack it proves
The sample route `/` renders a value from a remote `query` (`src/routes/greeting.remote.ts`), awaited in markup, and imports its helper through `#lib`. So one build proves runes, async, remote functions and `#lib` together.

### D7. Sample package
`packages/sample` (`@livespec/sample`) exports one pure function and has one `bun test` test. It exports TypeScript source directly (`"exports": { ".": "./src/index.ts" }`), with no build step; this is the pattern later packages copy. `domain-contracts` may delete it once a real package exists.

### D8. Lint and format scope
- oxlint lints all JS/TS files not ignored by `.gitignore`. oxlint 1.96 does not lint `<script>` blocks in `.svelte` files; `svelte-check` covers them.
- oxfmt checks every file type it supports, except `docs/`, `openspec/` and `LICENSE.md` (D11) (approved prose and OpenSpec-generated files; rewrapping them adds noise with no value). oxfmt 0.81 does not format `.svelte` files; they are left as written. `scripts/design/*.ts` are formatted once in this change.
- Configuration in `.oxlintrc.json` and `.oxfmtrc.json` at the root; both keep their default rules. `lint` runs with `--deny-warnings`, because oxlint exits 0 on warnings otherwise.

### D9. CI
`.github/workflows/ci.yml` runs on `pull_request` and on `push` to `main`: checkout, `oven-sh/setup-bun` with `bun-version-file: package.json`, `bun install --frozen-lockfile`, `bun run check`. One job on `ubuntu-latest`.
- Why: `--frozen-lockfile` fails on lockfile drift, which keeps the pins honest. macOS is not in the matrix: the scaffold has no platform-specific code (add it when a change ships some).

### D10. `AGENTS.md` and `.gitignore`
`AGENTS.md` lists the commands (`bun install`, `bun run check` and its parts, `bun run --filter @livespec/web dev`), the layout, how to add a package, and the conventions (Bun only, English, the coding-standards skills, TDD). `.gitignore` covers `node_modules/`, `.svelte-kit/`, `build/`, `dist/`, `.env*` (except `.env.example`), `.DS_Store`, `.codegraph/`.

### D11. License: PolyForm Strict 1.0.0
`LICENSE.md` holds the PolyForm Strict License 1.0.0 verbatim (from `polyformproject/polyform-licenses`, tag `1.0.0`, `PolyForm-Strict-1.0.0.md`), preceded by one line `Required Notice: Copyright 2026 ttdua (https://github.com/ttdua/livespec)`, the notice format these licenses define. Every `package.json` sets `"license": "SEE LICENSE IN LICENSE.md"` (PolyForm Strict has no SPDX identifier). `README.md` gets a short License section. `LICENSE.md` is excluded from the format check so the legal text stays verbatim.
- Why: owner requirement at the plan gate: personal use allowed, no commercial use, no forks that build similar software; open-sourcing is planned later. PolyForm Strict permits only noncommercial use and grants no right to distribute or to make changes or new works.
- Alternatives: PolyForm Noncommercial 1.0.0 (allows noncommercial changes and redistribution, so forks are allowed; rejected); CC BY-NC-ND 4.0 (not designed for software, no patent terms; rejected); "All rights reserved" with no license (gives no personal-use permission; rejected).

## Risks / Trade-offs

- [`.svelte` files are neither oxlint-linted nor oxfmt-formatted] → `svelte-check --fail-on-warnings` catches type and Svelte warnings; revisit when oxlint/oxfmt add Svelte support.
- [TypeScript held at 6.0.x] → recorded in D3 with the condition to lift it.
- [`adapter_missing` warning on every build] → expected and documented in `AGENTS.md`; removed by `adapter-bun-fork`.
- [Experimental features (remote functions, async) can change in SvelteKit minor releases] → exact pins plus `--frozen-lockfile`; upgrades are deliberate.
- [GitHub's Terms of Service let any user view and fork a public repository on GitHub, whatever the license] → the license still forbids using a fork to change or redistribute the software; keep the repository private if even GitHub forks must be prevented. Owner decision, outside this change.
- [Outside contributions would complicate the later open-source relicensing] → the owner, as sole copyright holder, can relicense freely; accept outside contributions only under a contributor agreement (out of scope here).
- [CI only on Linux] → no platform-specific code yet; add a macOS job with the first change that has any.
