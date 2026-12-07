# repo-scaffold Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/repo-scaffold/spec.md` and `design.md` (decisions D1–D10).

**Goal:** Turn the repository into a Bun workspace with a SvelteKit 3 web app, one sample package, one `bun run check` quality gate and a CI workflow running it.

**Architecture:** The root owns all tooling (TypeScript, oxlint, oxfmt, `bun test`) and scripts. `apps/web` owns only what SvelteKit must run in place (`build`, `typecheck` via `svelte-check`). Repository invariants (pins, layout, scripts, CI, docs) are pinned by `bun test` files under `tests/repo/`.

**Tech Stack:** Bun 1.4.5, TypeScript 6.0.3, SvelteKit 3.5.0, Svelte 5.60.2, Vite 8.4.1, `@sveltejs/vite-plugin-svelte` 7.3.3, svelte-check 4.7.9, oxlint 1.96.0, oxfmt 0.81.0, `@types/bun` 1.4.5, GitHub Actions (`actions/checkout@v7`, `oven-sh/setup-bun@v2`).

## Global Constraints

- Bun only (`bun`, `bunx`); no other lockfile. Every dependency is added with `bun add -d -E` (exact).
- Versions exactly as in Tech Stack; TypeScript stays on 6.0.x (D3).
- Code, docs, commit messages in English. Conventional commit prefixes (`chore:`, `feat:`, `test:`, `ci:`, `docs:`).
- No adapter, no database, no domain code. The `adapter_missing` build warning is expected.
- No `svelte.config.*` file; SvelteKit/Svelte options live only in `apps/web/vite.config.ts`.
- `docs/` and `openspec/` are never reformatted.

## Review Focus

1. **Clean clone without `.svelte-kit/`**: `apps/web/tsconfig.json` extends `$app/tsconfig`, which needs generated files. Expect `bun run typecheck` to pass on a fresh clone → the web `typecheck` script runs `svelte-kit sync` first; Task 3 Step 6 runs `check` in a fresh clone.
2. **Warnings that do not fail**: oxlint exits 0 on warnings and `svelte-check` exits 0 on warnings unless told otherwise → `lint` uses `--deny-warnings`, web `typecheck` uses `--fail-on-warnings`; pinned by `tests/repo/scripts.test.ts` and exercised in Task 3 Step 5.
3. **Range versions slipping in** (`bun add` without `-E`) → `tests/repo/versions.test.ts` fails on any `^`, `~`, `>`, `<`, `*` or `x` range.
4. **Format check rewriting approved docs or the license** → `.oxfmtrc.json` ignores `docs/**`, `openspec/**` and `LICENSE.md`; `tests/repo/format-scope.test.ts` asserts all three, and `tests/repo/license.test.ts` hashes the license body.
5. **CI passing without running check** (wrong trigger, missing `--frozen-lockfile`) → `tests/repo/ci.test.ts` parses the workflow and asserts triggers and commands.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| Root scripts | new | `package.json` `scripts`: `typecheck` = `tsc -p . && bun run --filter @livespec/web typecheck`; `lint` = `oxlint --deny-warnings`; `format` = `oxfmt`; `format:check` = `oxfmt --check`; `test` = `bun test`; `build` = `bun run --filter @livespec/web build`; `check` = `bun run typecheck && bun run lint && bun run format:check && bun run test && bun run build` | yes |
| Root workspace manifest | new | `package.json`: `"name": "livespec"`, `"private": true`, `"type": "module"`, `"workspaces": ["apps/*", "packages/*"]`, `"packageManager": "bun@1.4.5"`, `"engines": { "bun": ">=1.4" }`, `"license": "SEE LICENSE IN LICENSE.md"` | yes |
| `#lib` alias | new | `apps/web/package.json` `"imports": { "#lib": "./src/lib/index.ts", "#lib/*": "./src/lib/*" }` | yes |
| Web workspace scripts | new | `apps/web/package.json` `scripts`: `dev` = `vite dev`; `build` = `vite build`; `preview` = `vite preview`; `typecheck` = `svelte-kit sync && svelte-check --tsconfig ./tsconfig.json --fail-on-warnings` | yes |
| Package layout | new | `packages/<name>/package.json`: `"name": "@livespec/<name>"`, `"private": true`, `"type": "module"`, `"license": "SEE LICENSE IN LICENSE.md"`, `"exports": { ".": "./src/index.ts" }`; source and `*.test.ts` in `src/` | yes |
| `add` | new | `packages/sample/src/index.ts`: `export function add(a: number, b: number): number` | no |
| `greeting` | new | `apps/web/src/lib/greeting.ts`: `export function greeting(name: string): string` returning `` `Hello, ${name}` ``; re-exported from `apps/web/src/lib/index.ts` | no |
| `getGreeting` | new | `apps/web/src/routes/greeting.remote.ts`: `export const getGreeting = query(async () => greeting('livespec'))` | no |
| CI workflow | new | `.github/workflows/ci.yml`, name `ci`; `on: pull_request` and `push: branches: [main]`; one job `check` on `ubuntu-latest`: checkout, `oven-sh/setup-bun@v2` with `bun-version-file: package.json`, `bun install --frozen-lockfile`, `bun run check` | yes |
| oxfmt config | new | `.oxfmtrc.json`: `{ "ignorePatterns": ["docs/**", "openspec/**", "LICENSE.md"] }` | no |
| `LICENSE.md` | new | Line 1 `Required Notice: Copyright 2026 ttdua (https://github.com/ttdua/livespec)`, one blank line, then `PolyForm-Strict-1.0.0.md` from `polyformproject/polyform-licenses` tag `1.0.0` byte for byte (SHA-256 of that body `9eb48619fbc193ab7bb327b090cfcc703000265b83e670f81f231d0b1c43c56e`) | yes |
| oxlint config | new | `.oxlintrc.json`: `{}` (default rule set; oxlint already skips `.gitignore`d paths) | no |
| Test helpers | new | `tests/repo/helpers.ts`: `export const ROOT: string` (repo root from `import.meta.dir`); `export type PackageJson = { name?: string; workspaces?: string[]; packageManager?: string; engines?: Record<string, string>; license?: string; scripts?: Record<string, string>; imports?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }`; `export async function readJson<T>(relPath: string): Promise<T>`; `export async function workspaceManifests(): Promise<{ path: string; json: PackageJson }[]>` (root + `apps/*/package.json` + `packages/*/package.json`, via `Bun.Glob`). `license?` added during apply for `license.test.ts` (internal deviation, see apply.md) | no |

---

## Task 1: Root workspace, tooling and sample package — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `package.json`, `bun.lock`, `.gitignore`, `tsconfig.json`, `.oxlintrc.json`, `.oxfmtrc.json`, `LICENSE.md`
- Create: `packages/sample/package.json`, `packages/sample/src/index.ts`, `packages/sample/src/index.test.ts`
- Create: `tests/repo/helpers.ts`, `tests/repo/workspace.test.ts`, `tests/repo/versions.test.ts`, `tests/repo/gitignore.test.ts`, `tests/repo/format-scope.test.ts`, `tests/repo/license.test.ts`
- Modify: `scripts/design/*.ts` (formatting only), `README.md` (License section; formatting)

**Interfaces:**
- Produces: Test helpers (see Contracts).
- Produces: root scripts `typecheck`, `lint`, `format`, `format:check`, `test` (see Contracts; `typecheck` is `tsc -p .` until Task 2 Step 6).

- [ ] **Step 1: Write the failing invariant tests**

`tests/repo/workspace.test.ts`:
- `"root declares apps/* and packages/* workspaces"` → `expect(pkg.workspaces).toEqual(["apps/*", "packages/*"])`
- `"root declares Bun 1.4 or later"` → `pkg.packageManager` matches `/^bun@1\.(4|[5-9]|\d{2,})\./`; `expect(pkg.engines?.bun).toBe(">=1.4")`
- `"only the Bun lockfile exists"` → `bun.lock` exists; `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock` do not
- `"workspaces are linked"` → the `workspaces` object of `bun.lock` (parse with `Bun.JSONC.parse` or strip trailing commas) has the key `packages/sample` with `name` `@livespec/sample` (Task 2 Step 1 adds `apps/web`). Bun 1.4.5 does not create `node_modules/@livespec/*` for a workspace nobody depends on, so the lockfile is the evidence of discovery (apply ruling).

`tests/repo/versions.test.ts`:
- `"every declared dependency is an exact version"` → for each manifest from `workspaceManifests()`, every value of `dependencies` and `devDependencies` either starts with `workspace:` or matches `/^\d+\.\d+\.\d+(-[\w.]+)?$/`
- `"lockfile pins SvelteKit 3 and Svelte 5"` → **skipped in this task** with `test.todo`; implemented in Task 2 Step 1

`tests/repo/gitignore.test.ts`, using `git check-ignore -q <path>` through `Bun.spawnSync` (exit 0 = ignored):
- `"generated and local files are ignored"` → `node_modules/x`, `apps/web/.svelte-kit/x`, `apps/web/build/x`, `packages/sample/dist/x`, `.env`, `.env.local` are ignored
- `"example env file is not ignored"` → `.env.example` is not ignored

`tests/repo/format-scope.test.ts`:
- `"format check ignores docs, openspec and the license"` → `.oxfmtrc.json` `ignorePatterns` contains `"docs/**"`, `"openspec/**"` and `"LICENSE.md"`

`tests/repo/license.test.ts`:
- `"license is PolyForm Strict 1.0.0 with the required notice"` → first line of `LICENSE.md` equals the notice in the `LICENSE.md` contract; the text after the first `\n\n` has SHA-256 (`new Bun.CryptoHasher("sha256")`) equal to the contract hash
- `"every manifest points to the license"` → each manifest from `workspaceManifests()` has `license === "SEE LICENSE IN LICENSE.md"`
- `"readme names the license"` → `README.md` contains `PolyForm Strict License 1.0.0` and `](LICENSE.md)`

- [ ] **Step 2: Run them and see them fail**

Run: `bun test tests/repo`
Expected: FAIL (no `package.json`, no `.gitignore`, no `.oxfmtrc.json`).

- [ ] **Step 3: Add the root manifest, `.gitignore` and dev dependencies**

Write the root manifest from Contracts. `LICENSE.md` per its contract: `curl -sfL https://raw.githubusercontent.com/polyformproject/polyform-licenses/1.0.0/PolyForm-Strict-1.0.0.md` appended after the notice line and a blank line (never retype or reformat the text). `README.md`: add `## License` with one sentence: source-available under the [PolyForm Strict License 1.0.0](LICENSE.md): personal and other noncommercial use only, no distribution, no changes or derived works. `.gitignore`: `node_modules/`, `.svelte-kit/`, `build/`, `dist/`, `.env`, `.env.*`, `!.env.example`, `.DS_Store`, `.codegraph/`, `*.log`.
Run: `bun add -d -E typescript@6.0.3 @types/bun@1.4.5 oxlint@1.96.0 oxfmt@0.81.0`

- [ ] **Step 4: Add root `tsconfig.json`, `.oxlintrc.json`, `.oxfmtrc.json`**

`tsconfig.json` `compilerOptions`: `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `target: "ESNext"`, `module: "Preserve"`, `moduleResolution: "bundler"`, `allowImportingTsExtensions`, `noEmit`, `skipLibCheck`, `types: ["bun"]`; `include: ["packages/*/src", "tests"]` (not `scripts/`, D4). Lint and format configs as in Contracts.

- [ ] **Step 5: Write the sample package test, see it fail, implement `add`**

`packages/sample/src/index.test.ts`: `test("add returns the sum", () => expect(add(2, 3)).toBe(5))`.
Run: `bun test packages/sample` → FAIL (module missing). Add `packages/sample/package.json` (Package layout contract, name `@livespec/sample`) and `add` in `src/index.ts`. Run `bun install` then `bun test packages/sample` → PASS.

- [ ] **Step 6: Add root scripts, format once, run everything**

Add `typecheck` (`tsc -p .` for now), `lint`, `format`, `format:check`, `test` from Contracts.
Run: `bun run lint` first. Spike evidence: `oxlint --deny-warnings` is clean on today's `scripts/design/*.ts`; if it is not, fix the findings minimally in those files (they stay in Files) rather than ignoring them.
Run: `bun run format` (formats `scripts/design/*.ts`, manifests, configs; must not touch `docs/` or `openspec/` — confirm with `git status --short docs openspec` printing nothing).
Run: `bun run typecheck && bun run lint && bun run format:check && bun run test`
Expected: exit 0; `bun test` reports the sample test and the repo tests passing (one `todo`).

- [ ] **Step 7: Commit**

```bash
git status --short   # expect only the files listed above
git add package.json bun.lock .gitignore tsconfig.json .oxlintrc.json .oxfmtrc.json LICENSE.md packages tests scripts/design README.md
git commit -m "chore: add Bun workspace, root tooling and sample package"
```

---

## Task 2: Web application — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `apps/web/package.json`, `apps/web/vite.config.ts`, `apps/web/tsconfig.json`, `apps/web/src/app.html`, `apps/web/src/lib/index.ts`, `apps/web/src/lib/greeting.ts`, `apps/web/src/routes/greeting.remote.ts`, `apps/web/src/routes/+page.svelte`
- Create: `tests/repo/web.test.ts`
- Modify: `tests/repo/versions.test.ts`, root `package.json` (`typecheck`, `build`), `bun.lock`

**Interfaces:**
- Consumes: `ROOT`, `readJson`, `workspaceManifests` from `tests/repo/helpers.ts`.
- Produces: workspace `@livespec/web` with scripts from the Web workspace scripts contract; root `build`.

- [ ] **Step 1: Write the failing tests**

`tests/repo/web.test.ts`:
- `"web app is configured in vite.config.ts only"` → `apps/web/vite.config.ts` exists; `apps/web/svelte.config.js` and `apps/web/svelte.config.ts` do not
- `"vite config enables runes, async and remote functions"` → the text of `vite.config.ts` contains `runes: true`, `async: true` and `remoteFunctions: true`
- `"#lib resolves through package imports"` → `apps/web/package.json` `imports` equals the `#lib` alias contract

In `tests/repo/workspace.test.ts` extend `"workspaces are linked"` with the `bun.lock` workspace key `apps/web` (name `@livespec/web`).
In `tests/repo/versions.test.ts` replace the `todo` with `"lockfile pins SvelteKit 3 and Svelte 5"`: read `bun.lock` as text; assert it contains `"@sveltejs/kit@3.` and `"svelte@5.`.
Run: `bun test tests/repo` → FAIL.

- [ ] **Step 2: Add the workspace manifest and dependencies**

Write `apps/web/package.json` (name `@livespec/web`, `private`, `type: module`, `license: "SEE LICENSE IN LICENSE.md"`, `imports` and scripts from Contracts). From `apps/web`: `bun add -d -E @sveltejs/kit@3.5.0 svelte@5.60.2 vite@8.4.1 @sveltejs/vite-plugin-svelte@7.3.3 svelte-check@4.7.9` (TypeScript comes from the root pin).

- [ ] **Step 3: Add `vite.config.ts`, `tsconfig.json`, `app.html`**

`vite.config.ts`: `defineConfig({ plugins: [sveltekit({ compilerOptions: { runes: true, experimental: { async: true } }, experimental: { remoteFunctions: true } })] })`.
`tsconfig.json`: `"extends": "$app/tsconfig"`, `include: ["src", "test", "*"]`, `exclude: ["src/service-worker"]`, `compilerOptions: { strict: true, noUncheckedIndexedAccess: true }` (D4; any other `extends` fails the build with `tsconfig_extends_missing`).
`src/app.html`: minimal document with `lang="en"`, `%sveltekit.head%` and `%sveltekit.body%`.

- [ ] **Step 4: Add the sample route**

`greeting` and the `#lib` index per Contracts; `getGreeting` in `src/routes/greeting.remote.ts` importing `greeting` from `#lib`; `src/routes/+page.svelte` renders `<h1>{await getGreeting()}</h1>`.

- [ ] **Step 5: Run the web checks**

Run: `bun run --filter @livespec/web typecheck` → `svelte-check found 0 errors and 0 warnings`.
Run: `bun run --filter @livespec/web build` → `✓ built`, with only the `adapter_missing` warning.
Run: `cd apps/web && (bunx vite preview --port 4719 --strictPort & echo $! > /tmp/preview.pid)`, then retry `curl -s localhost:4719/ | grep -c "Hello, livespec"` for up to 10 s → `1`; stop with `kill $(cat /tmp/preview.pid); lsof -ti :4719 | xargs -r kill` and confirm port 4719 is free (`lsof -ti :4719` prints nothing).

- [ ] **Step 6: Wire the root scripts and run the tests**

Root `typecheck` and `build` become the Contracts values.
Run: `bun run format && bun run typecheck && bun run lint && bun run format:check && bun test && bun run build`
Expected: exit 0; all `tests/repo` tests pass.

- [ ] **Step 7: Commit**

```bash
git status --short   # expect only the files listed above
git add apps/web tests/repo package.json bun.lock
git commit -m "feat: add SvelteKit 3 web app with a sample remote-function route"
```

---

## Task 3: Quality command, CI and conventions — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `.github/workflows/ci.yml`, `AGENTS.md`
- Create: `tests/repo/scripts.test.ts`, `tests/repo/ci.test.ts`, `tests/repo/agents-md.test.ts`
- Modify: root `package.json` (`check`)

**Interfaces:**
- Consumes: root scripts from Tasks 1–2; `ROOT`, `readJson` from `tests/repo/helpers.ts`.
- Produces: root `check`; CI workflow; `AGENTS.md`.

- [ ] **Step 1: Write the failing tests**

`tests/repo/scripts.test.ts`:
- `"check runs every step in order and stops at the first failure"` → `scripts.check` equals the Contracts value exactly (`&&` chaining gives stop-on-failure)
- `"warnings fail lint and web typecheck"` → `scripts.lint` contains `--deny-warnings`; `apps/web` `scripts.typecheck` contains `--fail-on-warnings`

`tests/repo/ci.test.ts`, parsing `.github/workflows/ci.yml` with `Bun.YAML.parse`:
- `"ci runs on pull requests and pushes to main"` → `on.pull_request` is present; `on.push.branches` equals `["main"]`
- `"ci installs from the frozen lockfile and runs check"` → the `run` steps of job `check`, in order, include `bun install --frozen-lockfile` and `bun run check`, with the index of the install step lower than the index of the check step
- `"ci uses the Bun version from package.json"` → the `oven-sh/setup-bun@v2` step has `with.bun-version-file` equal to `package.json` (setup-bun reads `packageManager` first, then `engines.bun`; verified in its `src/utils.ts`)

`tests/repo/agents-md.test.ts`:
- `"names the commands"` → `AGENTS.md` contains `bun install`, `bun run check`, `bun run typecheck`, `bun run lint`, `bun run format:check`, `bun run test`, `bun run build`
- `"names layout and conventions"` → contains `apps/web`, `packages/`, a heading `## Adding a package`, and the phrases `Bun only`, `English`, `coding-standards`, `TDD`

Run: `bun test tests/repo` → FAIL.

- [ ] **Step 2: Add the `check` script**

Value from Contracts. Run `bun test tests/repo/scripts.test.ts` → PASS.

- [ ] **Step 3: Add the CI workflow**

As in the CI workflow contract, steps: `actions/checkout@v7`; `oven-sh/setup-bun@v2` with `bun-version-file: package.json`; `run: bun install --frozen-lockfile`; `run: bun run check`. Run `bun test tests/repo/ci.test.ts` → PASS.

- [ ] **Step 4: Write `AGENTS.md`**

Sections: purpose (one line); `## Commands` (`bun install`, `bun run check` and each step it runs, `bun run format`, `bun run --filter @livespec/web dev`); `## Layout` (`apps/web`, `packages/*`, `tests/repo`, `scripts/design` not type-checked); `## Adding a package` (copy `packages/sample`, rename to `@livespec/<name>`, `bun install`, add deps with `bun add -E`); `## Conventions` (Bun only; English for code, docs and commits; skills `coding-standards`, `ddd-standards`, `svelte-coding-standards`; TDD; exact versions; `#lib` instead of `$lib`; `adapter_missing` warning expected until `adapter-bun-fork`). Run `bun test tests/repo/agents-md.test.ts` → PASS.

- [ ] **Step 5: Exercise every failure gate by hand**

For each case make the change, run the command, confirm a non-zero exit, then revert (`git checkout -- <file>` / delete the file):
- `packages/sample/src/bad.ts` with `export const b: number = ([] as number[])[0];` → `bun run typecheck` fails naming the file
- `apps/web/src/routes/bad/+page.svelte` with `<script lang="ts">let x: number = "a";</script>{x}` → `bun run typecheck` fails
- `apps/web/src/routes/warn/+page.svelte` with `<img src="a.png" />` → `bun run typecheck` fails (a11y warning)
- `debugger;` inside `add` → `bun run lint` fails
- `packages/sample/src/index.ts` with an extra blank line and bad spacing → `bun run format:check` fails listing it; a badly formatted `docs/x.md` is not reported
- `expect(add(2, 3)).toBe(6)` → `bun run test` fails; with the typecheck error from the first case in place, `bun run check` stops after typecheck (no lint output)
- change `oxlint` to `1.95.0` in root `package.json` without installing → `bun install --frozen-lockfile` fails; revert `package.json` and `bun.lock`

After all cases: `git status --short` prints nothing before Step 6.
Record the commands and exit codes in the apply receipt.

- [ ] **Step 6: Format and run check in the worktree**

Run: `bun run format && bun run check` → exit 0.

- [ ] **Step 7: Commit**

```bash
git status --short   # expect only the files listed above
git add package.json .github AGENTS.md tests/repo
git commit -m "ci: add bun run check gate, CI workflow and AGENTS.md"
```

- [ ] **Step 8: Fresh-clone run (after the commit)**

Run: `tmp=$(mktemp -d) && git clone -q . "$tmp/c" && cd "$tmp/c" && bun install --frozen-lockfile && bun run check; echo "exit=$?"; git status --short`
Expected: `exit=0`; `git status --short` prints nothing (no generated file untracked). If it fails, fix in the worktree and commit a follow-up; never amend a reviewed commit.

CI on a pull request (acceptance "CI runs and passes on a pull request") is confirmed at finalize, when the PR is opened.

---

## Scenario → test

- Clean clone installs → Task 3 Step 8 (fresh clone, `bun install --frozen-lockfile`)
- Workspaces are discovered → `workspace.test.ts` "root declares apps/* and packages/* workspaces" + "workspaces are linked"
- Bun version is declared → `workspace.test.ts` "root declares Bun 1.4 or later"
- Only the Bun lockfile exists → `workspace.test.ts` "only the Bun lockfile exists"
- Lockfile pins SvelteKit 3 and Svelte 5 → `versions.test.ts` "lockfile pins SvelteKit 3 and Svelte 5"
- Declared versions are exact → `versions.test.ts` "every declared dependency is an exact version"
- Lockfile drift fails install → Task 3 Step 5 (manual, drift case)
- Sample route builds → `bun run build` inside `bun run check` (Task 2 Step 6, CI)
- Sample route renders remote data → Task 2 Step 5 (preview + `curl`)
- #lib imports resolve → `web.test.ts` "#lib resolves through package imports" + web typecheck and build of `greeting.remote.ts`
- No legacy Svelte config → `web.test.ts` "web app is configured in vite.config.ts only"
- Type error fails typecheck → Task 3 Step 5 (package and `.svelte` cases)
- Unchecked index access fails typecheck → Task 3 Step 5 (`bad.ts` case)
- Svelte warning fails typecheck → `scripts.test.ts` "warnings fail lint and web typecheck" + Task 3 Step 5 (`<img>` case)
- Sample package test runs → `packages/sample/src/index.test.ts` "add returns the sum"
- Failing test fails the run → Task 3 Step 5 (wrong expectation case)
- Lint error fails lint → `scripts.test.ts` "warnings fail lint and web typecheck" + Task 3 Step 5 (`debugger` case)
- Unformatted file fails format check → Task 3 Step 5 (format case)
- Docs and license are not format-checked → `format-scope.test.ts` "format check ignores docs, openspec and the license" + Task 3 Step 5 (`docs/x.md`)
- Clean clone passes check → Task 3 Step 8
- Any failing step fails check → `scripts.test.ts` "check runs every step in order and stops at the first failure" + Task 3 Step 5
- Later steps do not run after a failure → `scripts.test.ts` (same test) + Task 3 Step 5 (`check` stops after typecheck)
- Pull request runs check → `ci.test.ts` "ci runs on pull requests and pushes to main" + PR run at finalize
- Push to main runs check → `ci.test.ts` "ci runs on pull requests and pushes to main"
- Failing check fails the workflow → `ci.test.ts` "ci installs from the frozen lockfile and runs check" (plain `run` steps fail the job on non-zero exit)
- Generated and local files stay untracked → `gitignore.test.ts` "generated and local files are ignored" + Task 3 Step 8 (`git status --short` empty)
- Example env file is not ignored → `gitignore.test.ts` "example env file is not ignored"
- AGENTS.md names the commands → `agents-md.test.ts` "names the commands"
- AGENTS.md names layout and conventions → `agents-md.test.ts` "names layout and conventions"
- License text is PolyForm Strict → `license.test.ts` "license is PolyForm Strict 1.0.0 with the required notice"
- Every manifest points to the license → `license.test.ts` "every manifest points to the license" (covers `apps/web` from Task 2 on, through `workspaceManifests()`)
- README names the license → `license.test.ts` "readme names the license"
