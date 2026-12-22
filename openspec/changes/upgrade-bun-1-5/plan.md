# Upgrade to Bun 1.5 Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Run the repository on Bun 1.5.0 with `bun lint`, `bun fmt`, a TypeScript 7.1 web check, an `adapter-bun` fork on upstream 1.0.4 and an ahead-of-time compiled `livespec` binary.

**Architecture:** `Taskfile.yml` stays the only home of commands; only the tools behind `lint:*`, `fmt:ts` and `build:web` change. Repository tests in `tests/repo` pin each decision. Tasks run one after another because all of them touch `package.json`, `bun.lock` or `Taskfile.yml`.

**Tech Stack:** Bun 1.5.0, go-task, TypeScript 6.0.3 and 7.1.2, svelte-check 4.8.2, SvelteKit 3.6.0.

## Global Constraints

- Exact versions only. New or changed: `bun@1.5.0`, `@types/bun` and `bun-types` `1.5.0`, `@sveltejs/kit` `3.6.0`, `@sveltejs/adapter-server` `0.2.1`, `svelte-check` `4.8.2`, `@sveltejs/ts-content-mapper` `0.2.2`, `@typescript/native` = `npm:typescript@7.1.2`. `typescript` stays `6.0.3`.
- No lint rule dropped, no new entry in `lint/exceptions.json`, no timeout raised, no retry.
- `bun lint`, `bun fmt` and `bun check` always get `--no-script`.
- Commits use English conventional messages and pass the hooks; never `--no-verify`. Put Bun 1.4.5 first on `PATH` for Task 1 and 1.5.0 from Task 2 on.
- Keep downloads (Bun 1.4.5, adapter tarballs) in new temporary directories outside the repository.

## Review Focus

1. A rule that `bun lint` does not know, or that needs types and does not run → the gate must fail, not skip it. Test in Task 5.
2. A fresh clone where nothing was built or type-checked → lint and tests give the same result as on a warm checkout. Checks in Tasks 1 and 4.
3. `livespec` started inside a repository that has its own `.env` → it starts with its own settings. Test in Task 6.
4. An import of a deleted `.svelte` component from a `.ts` file → the web check fails although the lint shim declares `*.svelte`. Test in Task 4.
5. A build that starts while another build in the same process has cached the directory → the generated file is found. Test in Task 3.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `requirePreparedWebBuild` (`tests/support/web-binary.ts`) | new | `(root?: string) => void`; `root` defaults to `ROOT`. Runs `task --status build:web` in `root`; throws `Error` containing ``run `task build:web` first`` on a non-zero exit | no |
| `nestedWebBuilds` (`tests/repo/determinism-scan.ts`) | new | `(file: string, source: string) => number[]`; lines of a literal `spawn`/`spawnSync` argv starting `"task"` and naming `test`, `test:unit`, `check`, `build`, `build:web`, `e2e` or `e2e:playwright`, in a file that does not call `requirePreparedWebBuild(` | no |
| `isExactVersion` (`tests/repo/helpers.ts`) | new | `(version: string) => boolean`; true for `workspace:*`-style references, an exact version, and `npm:<name>@<exact version>` | no |
| `scripts/measure-binary.ts` output | modified | JSON `{ sizeBytes: number, startMs: number, rssBytes: number }` | no |
| `apps/web/tsconfig.check.json` | new | `{ "extends": "./tsconfig.json", "exclude": ["src/service-worker", "src/svelte-shim.d.ts"], "contentMappers": [{ "package": "@sveltejs/ts-content-mapper", "include": ["src/**/*", "test/**/*"] }] }` | no |
| `apps/web` script `typecheck` | modified | `svelte-check --tsconfig ./tsconfig.check.json --fail-on-warnings --tsgo` | no |
| `web:sync` task | new | `internal: true`, `run: once`, `deps: [deps:node]`, `dir: apps/web`, sources `apps/web/src/**`, `apps/web/static/**`, `apps/web/*.ts`, `apps/web/package.json`, `bun.lock` (written relative to `dir`), `status`: `test -f 'node_modules/$app/tsconfig.json'` and `test -f .svelte-kit/types/route_meta_data.json` (changed after the Task 4 review: `sync` also writes the second file, and a deleted `.svelte-kit` would otherwise not be noticed), command `bunx --no-install svelte-kit sync`; a dependency of `lint:ts` and `lint:types:web` | no |
| `lint:ts`, `lint:format`, `fmt:ts` commands | modified | `bun lint --no-script --type-aware --deny-warnings` (then `bun scripts/lint/check-exceptions.ts`), `bun fmt --no-script --check`, `bun fmt --no-script` | no |
| Root `engines.bun` / `packageManager` | modified | `>=1.5` / `bun@1.5.0` | no |
| Web `buildOptions` | modified | `{ compile: { aot: true, autoloadDotenv: false, autoloadBunfig: false }, sourcemap: "none" }` (`autoloadBunfig` added after the whole-branch review; `sourcemap` added in Task 6 as `linked`, changed to `none` by the owner after apply because both give the same stacks and size: with the adapter's default `external`, an ahead-of-time binary reports every stack frame as `./compiled.js <anonymous>`) | no |
| `livespec` executable and `.env` | modified | No `.env` file is loaded; sources stay arguments, `LIVESPEC_*`, `config.toml`, defaults | yes |

---

## Task 1: Stable baseline — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `openspec/changes/upgrade-bun-1-5/measurements.md`
- Modify: `scripts/measure-binary.ts`, `tests/repo/determinism-scan.ts`, `tests/repo/test-determinism.test.ts`, `tests/support/web-binary.ts`, `tests/repo/hook-env.test.ts`, `tests/web/telemetry/bundle.test.ts`
- Test: `tests/repo/prepared-build.test.ts` (create)

**Interfaces:**
- Produces: `requirePreparedWebBuild`, `nestedWebBuilds`, `measurements.md` with a `Before` column.

- [ ] **Step 1:** In `scripts/measure-binary.ts`, build with `["task", "build:web"]` and add `rssBytes`, the median over the 5 starts of `ps -o rss= -p <pid>` times 1024, each read after 200 requests to `/`. Run `bun scripts/measure-binary.ts`; expected: one JSON line with three numbers.
- [ ] **Step 2:** On Bun 1.4.5, fill the `Before` column of `measurements.md`: `task lint` with `.task` removed, `task lint` after editing one `packages/*/src` file, `task test`, unit test count, binary size, start and memory, and `uptime` load for each.
- [ ] **Step 3:** Add failing scan tests in `test-determinism.test.ts`, `describe("nestedWebBuilds")`:

```ts
expect(nestedWebBuilds("a.test.ts", `Bun.spawnSync(["task", "test:unit", "--", "x"]);`)).toEqual([1]);
expect(nestedWebBuilds("a.test.ts", `requirePreparedWebBuild();\nBun.spawnSync(["task", "test:unit"]);`)).toEqual([]);
expect(nestedWebBuilds("a.test.ts", `Bun.spawn(["task", "lint"]);\n// Bun.spawn(["task", "check"])`)).toEqual([]);
```

  Extend the rule test `R7: tests use the prepared web build` to expect `offences(sources, nestedWebBuilds)` to equal `[]`.
- [ ] **Step 4:** Run `bun test tests/repo/test-determinism.test.ts`; expected: fails because `nestedWebBuilds` is missing.
- [ ] **Step 5:** Implement `nestedWebBuilds` beside `ownWebBuilds` with the same `codeOnly` approach, and state its limit (literal argv only) in the file header. Expected now: only the rule test fails and names `tests/repo/hook-env.test.ts`.
- [ ] **Step 6:** Write `tests/repo/prepared-build.test.ts`. Each test makes a temp directory with this Taskfile:

```yaml
version: "3"
tasks:
  build:web:
    sources: [in.txt]
    generates: [out.txt]
    cmds: [cp in.txt out.txt]
```

  Test `a stale build is refused without running the task`: with only `in.txt`, `requirePreparedWebBuild(dir)` throws ``run `task build:web` first`` and `out.txt` does not exist. Test `a current build is accepted`: after `task build:web` in `dir`, the call does not throw. Run; expected: fails, function missing.
- [ ] **Step 7:** Implement `requirePreparedWebBuild` and call it first in the `test tasks leave the hook's repository alone` test. Run both files; expected: pass.
- [ ] **Step 8:** In `bundle.test.ts`, set `CLIENT_DIRS` to `["apps/web/.svelte-kit/output/client"]` and remove both `.catch` fallbacks on `readdir` and `readFile`, so an unreadable path fails with its name. In the fixture test, collect the files of the directory roots with `filesUnder` as before.
- [ ] **Step 9:** Verify the cause is gone: `rm -rf .task && bun test tests/repo/hook-env.test.ts` fails with the new message and the modification time of `apps/web/.svelte-kit/output/client` is unchanged. Then `task check`; expected: exit 0.
- [ ] **Step 10:** Commit `fix(tests): a nested task run no longer rebuilds the web app under other tests`.

## Task 2: Bun 1.5.0 — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `package.json`, `bun.lock`, `packages/adapter-bun/package.json`, `packages/adapter-bun/test/upstream.test.ts`, `tsconfig.json`, `Taskfile.yml`, `tests/repo/workspace.test.ts`, `tests/repo/scripts.test.ts`, `packages/contracts/src/ports/forge/parts/issue-store.test.ts`, `packages/contracts/src/ports/forge/parts/pull-store.test.ts`, `packages/units/src/domain/evidence.test.ts`

**Interfaces:**
- Produces: a green gate on Bun 1.5.0 with the old linters still in place.

- [ ] **Step 1:** In `workspace.test.ts`, rename the helper to `isBunAtLeast_1_5`; accept `bun@1.5.0`, `bun@1.10.2`, `bun@2.0.0`; refuse `bun@1.4.5`, `npm@10.0.0`, `bun@1.5`; expect `engines.bun` to be `>=1.5`. In `scripts.test.ts`, add `playwright.config.ts` to the expected `lint:types:root` sources. Run both; expected: fail.
- [ ] **Step 2:** Set the versions from Global Constraints for Bun, `@types/bun` and `bun-types` (also in `upstream.test.ts`), run `bun install`, add `playwright.config.ts` to `include` in `tsconfig.json` and to the `lint:types:root` sources.
- [ ] **Step 3:** Run `bun check --no-script -p .`; expected: TS2769 in the two port tests. Make the expected arrays use `"not-found" as const`. In `evidence.test.ts`, drop `as EventId` in `ctx` and the import if it is then unused. Run again; expected: no type errors.
- [ ] **Step 4:** Check for the breaking changes: `rg -n 'expect\([^;]*\)\.(resolves|rejects)' packages tests apps -g '*.ts' | grep -v 'await\|return'` lists only `tests/repo/fixtures/lint/floating-async-expect.ts`; `rg -n 'jest\.mock|vi\.mock|mock\.module' packages tests apps` lists only awaited `mock.module` calls in `packages/adapter-bun/test`; no `Bun.serve` caller relies on development mode. Fix any other hit in this task.
- [ ] **Step 5:** Run `task check` once and `task test:unit` three times in a row; expected: exit 0 each, test count equal to Task 1's count plus tests added since.
- [ ] **Step 6:** Commit `build(repo-scaffold): Bun 1.5.0`.

## Task 3: adapter-bun on upstream 1.0.4 — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Delete: `packages/adapter-bun/compile.js`
- Create: `packages/adapter-bun/test/entry.test.ts`
- Modify: `packages/adapter-bun/{index.js,package.json,README.md}`, `packages/adapter-bun/test/{compile.test.ts,upstream.test.ts,upstream-data.ts,readme.test.ts}`, `apps/web/package.json`, `bun.lock`

**Interfaces:**
- Produces: `buildOptions.compile` objects reach `Bun.build` in the build process unchanged (used by Task 6).

- [ ] **Step 1:** Download `https://registry.npmjs.org/@sveltejs/adapter-bun/-/adapter-bun-1.0.4.tgz` and check its integrity: `sha512-554WS75O9U3a/w+OimCZeuMT+tDGkJzQJTi7Fuo8SYZHqpUCE4I7d602ujE0xf4uRVEoxsR06xiI54D1CV07Hg==`. Download 1.0.3 the same way into its own directory and check it against the current `UPSTREAM_INTEGRITY` before Step 2 replaces that value; Step 4 needs it as the merge base.
- [ ] **Step 2:** Update `upstream-data.ts`: that integrity, and `index.js` in `UPSTREAM_ORIGINAL` to `0c058540874dc9bd20def3af26d8efba86596e4a3eba91448dc5de5d31fcc009`. All other hashes are unchanged in 1.0.4. Change `1.0.3` to `1.0.4` in `upstream.test.ts` and `readme.test.ts`, and the expected manifest to `adapter-server` `0.2.1` and kit `3.6.0`. Write `entry.test.ts` with `mock.module` for `virtual:adapter-bun/entry`, `../src/handler.js` and `../src/assets.js`, loading `src/entry.js` as `handler.test.ts` loads its module: the entry is called once with exactly `handler`, `routes` and `setOrigin` (the mocked `set_origin`), and a spy on `Bun.serve` is not called. Run `bun test packages/adapter-bun`; expected: the manifest and README tests fail, `entry.test.ts` passes because it pins existing behaviour. Module mocks do not carry over into the next test file on Bun 1.5, so `handler.test.ts` stays unaffected.
- [ ] **Step 3:** In `compile.test.ts`, replace the first test with `finds the handoff file while another build is running`, keeping `fakeBuilder` (add `root`), the second test and the `}, 60_000);` ending, which `tests/repo/timeout-baseline.json` counts twice for this file:

```ts
// `warm` has read the directory of the handoff file; `busy` keeps the bundler occupied (#225)
const warm = Bun.build({ entrypoints: [join(server, 'warm.js')] }); // import '../seed.js'
const busy = Bun.build({ entrypoints: [join(root, 'busy/index.js')] }); // re-exports 1500 modules
await warm;
await adapter({ out, buildOptions: { compile: true } }).adapt(builder as never);
expect(existsSync(join(out, 'server'))).toBe(true);
await busy;
```

- [ ] **Step 4:** Merge upstream: `git merge-file` with the fork's `index.js`, upstream 1.0.3 and upstream 1.0.4. Resolve the one conflict to `const { envPrefix = '', precompress = false, entry, serverOptions = {}, buildOptions = {} } = opts;`. Restore upstream's `Bun.build({ …, throw: false, … })` call and its log handling, and delete `build_in_fresh_process`, the `fileURLToPath` import and `compile.js`. `diff` against pristine 1.0.4 must then show only the `entry` option and `entry_plugin`.
- [ ] **Step 5:** Set `version` `1.0.4`, the dependency versions and `files` in `packages/adapter-bun/package.json`, kit `3.6.0` in `apps/web/package.json`; run `bun install`.
- [ ] **Step 6:** Run `bun test packages/adapter-bun`; expected: all pass except the README test. Run `compile.test.ts` with the Bun 1.4.5 binary; expected: the new test fails, which proves it covers #225. Note both results in the commit body.
- [ ] **Step 7:** Update the README: version, integrity, download URL, the `index.js` row (only `entry` and the plugin), the file list of the diff recipe without `compile.js`, minimum Bun 1.5 for this repository while the runtime guard stays at upstream's 1.4. Replace the `git log --grep` recipe and rebase steps 2 and 3 with the three-way merge of Step 4 (no baseline commit, because it cannot pass the hook). Follow the recipe; expected: it lists exactly the documented files.
- [ ] **Step 8:** Run `task check`; expected: exit 0. Commit `refactor(adapter-bun): upstream 1.0.4, bundle in the build process again`.

## Task 4: Web type check on TypeScript 7.1 — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 3

**Files:**
- Create: `apps/web/tsconfig.check.json`, `apps/web/src/svelte-shim.d.ts`, `tests/repo/web-typecheck.test.ts`
- Modify: `Taskfile.yml`, `package.json`, `apps/web/package.json`, `bun.lock`, `tests/repo/{helpers.ts,versions.test.ts,scripts.test.ts}`, `openspec/changes/upgrade-bun-1-5/measurements.md`

**Interfaces:**
- Produces: `isExactVersion`; `apps/web/tsconfig.check.json`.

- [ ] **Step 1:** In `versions.test.ts`, add `npm aliases need an exact version`: `isExactVersion` is true for `7.1.2`, `workspace:*`, `npm:typescript@7.1.2`, `npm:@scope/x@1.0.0-rc.1` and false for `^7.1.2`, `npm:typescript@^7.1.2`, `npm:typescript`, `latest`. Use it in the existing test. Run; expected: fail, then implement and pass.
- [ ] **Step 2:** In `scripts.test.ts`, add `apps/web/*.json` to the expected `lint:types:web` sources and add `type checks are never incremental`: no `lint:types:*` command nor the web `typecheck` script matches `/(^|\s)(-i|--incremental)(\s|$)/`. Assert the exact `typecheck` script from Contracts, and that `lint:ts` and `lint:types:web` depend on `web:sync`.
- [ ] **Step 3:** Write `web-typecheck.test.ts`. Its helper creates a temp directory inside `apps/web/.svelte-kit/` with one component, one `.ts` file and this tsconfig, which inherits the real check config so that dropping the shim's exclude makes the test fail: `{ "extends": "../../tsconfig.check.json", "include": ["./**/*", "../../src/svelte-shim.d.ts"], "contentMappers": [{ "package": "@sveltejs/ts-content-mapper", "include": ["./**/*"] }] }`. It runs `svelte-check --tsgo --fail-on-warnings --output machine` on it and returns output and exit code. It must not write under `apps/web/src`, which other tests read. Assertions:

```ts
// Broken.svelte: const n: number = "x"; and <img src="a.png">
expect(code).not.toBe(0);
expect(out).toContain("TypeScript 7.1");
expect(out).toContain("Type 'string' is not assignable to type 'number'.");
expect(out).toContain("a11y_missing_attribute");
// uses.ts: import X from "./NoSuch.svelte"; const xs: string[] = []; export const first: string = xs[0];
expect(out).toContain("NoSuch.svelte");
expect(out).toContain("Type 'string | undefined' is not assignable to type 'string'.");
```

  Give it `// timeout:` with a reason only if it needs more than 5 s. Run; expected: fails, no TypeScript 7.
- [ ] **Step 4:** Add `@typescript/native` to the root `package.json`, `svelte-check` 4.8.2 and `@sveltejs/ts-content-mapper` to `apps/web/package.json`, then `tsconfig.check.json`, the `typecheck` script and the `web:sync` task from Contracts. Create the shim with Svelte's own declaration:

```ts
// Lint reads this instead of Svelte's declaration, which `svelte-check --tsgo` blanks in node_modules.
declare module "*.svelte" {
  import type { SvelteComponent } from "svelte";
  import type { LegacyComponentType } from "svelte/legacy";
  const Comp: LegacyComponentType;
  type Comp = SvelteComponent;
  export default Comp;
}
```

- [ ] **Step 5:** Run the tests of Steps 1 to 3; expected: pass.
- [ ] **Step 6:** Compare with TypeScript 6: put `const n: number = "x";`, `const xs: string[] = []; const first: string = xs[0];` and an `<img>` without `alt` into `apps/web/src/lib/features/projects/components/ProjectList.svelte`, run `svelte-check` with `tsconfig.json` and with `tsconfig.check.json --tsgo`; expected: the same three findings at the same lines. Restore the file and record the result.
- [ ] **Step 7:** Check order independence on a clean install: remove all `node_modules`, `apps/web/.svelte-kit` and `.task`, run `bun install --frozen-lockfile`, then `task lint:ts`, `task --force lint:types`, `task lint:ts`; expected: exit 0 three times. `--force` matters: a skipped type check would prove nothing.
- [ ] **Step 8:** Run `task check`; expected: exit 0. Commit `build(web): type check the web app on TypeScript 7.1`.

## Task 5: bun lint and bun fmt — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Normal
**Blocked by:** Task 4

**Files:**
- Modify: `Taskfile.yml`, `package.json`, `bun.lock`, `tests/repo/{lint-rules,format-scope,scripts,versions,web-typecheck}.test.ts`, `packages/adapter-bun/test/entry.test.ts`, `AGENTS.md`, `scripts/lint/livespec-plugin.ts` (comments), `packages/adapter-bun/README.md`, `packages/requests/src/server/lifecycle.test.ts` and any other file `bun fmt` reformats, `openspec/changes/upgrade-bun-1-5/measurements.md`

**Interfaces:**
- Consumes: the lint shim of Task 4.
- Produces: `lint:ts`, `lint:format`, `fmt:ts` as in Contracts.

- [ ] **Step 1:** While oxlint 1.96 is still installed, run both linters with `--type-aware -f json` on a temporary `packages/sample/src` file with deliberate violations, once as production and once as `.test.ts`. Expected: the same set of file, line and rule. Record counts and remove the files. If a finding is missing from `bun lint`, stop and report: the condition for this task is not met.
- [ ] **Step 2:** In `lint-rules.test.ts`, replace `["bunx", "oxlint", …]` with `["bun", "lint", "--no-script", …]`; keep all expected lines. Add:
  - `every configured rule runs`: the output of `bun lint --no-script --type-aware --doctor` contains `rules run natively` and does not match `/rules? do(es)? not run/`.
  - `the doctor check notices an unknown rule`: the same command with a temp config that enables `eslint/no-such-rule` contains `is not supported: no-such-rule`.
  - `a lint error in a component script is reported`: a temp `.svelte` file with `debugger;` in `<script lang="ts">` gives `no-debugger` and a non-zero exit.

  In `format-scope.test.ts`, add `bun fmt honours the ignore scope`: in a temp directory holding a copy of `.oxfmtrc.json` and unformatted `scripts/a.ts`, `docs/a.md`, `openspec/a.md`, `LICENSE.md` and `apps/web/src/A.svelte`, `bun fmt --no-script --check` exits non-zero, names `scripts/a.ts` and none of the others.

  In `versions.test.ts`, add `no oxc packages`: no manifest declares `oxlint`, `oxlint-tsgolint` or `oxfmt`. In `scripts.test.ts`, assert the three commands from Contracts. Run; expected: the manifest and command tests fail.
- [ ] **Step 3:** Change the three tasks, test for `node_modules/.bin/playwright` in `deps:node`, remove the packages, run `bun install`.
- [ ] **Step 4:** Run `task fmt:ts` and review the diff; expected: `lifecycle.test.ts` and at most small manifest or JSON edits from this change. A wider reformat means the ignore scope is not honoured: stop and report.
- [ ] **Step 5:** Run `task lint:ts`; expected: exit 0 without new suppressions.
- [ ] **Step 6:** Replace the oxlint and oxfmt mentions in `AGENTS.md` (check steps, `task fmt`, layout, lint convention; note that editors show no inline lint findings yet) and in the plugin comments. The config file names and `oxlint-disable` comments stay.
- [ ] **Step 7a (review follow-ups of Tasks 3 and 4):** `web:sync` as in Contracts, with a test in `scripts.test.ts` that pins `run`, `status` and `sources`; `web-typecheck.test.ts` asserts that the lines with the type error and with `a11y_missing_attribute` name `Broken.svelte`; `entry.test.ts` uses a non-empty `routes` value and checks it with `toBe`; the adapter README's rebase loop sets `old` and `new` before using them.
- [ ] **Step 7:** Run `task check`; expected: exit 0. Commit `build(repo-scaffold): bun lint and bun fmt replace oxlint and oxfmt`.
- [ ] **Step 8:** With the task committed and `git status` empty, try the hook: committing a new `packages/sample/src/scratch.ts` with a `debugger;` line is refused; remove it with `git rm -f`, because lint reads the whole tree; then committing an unformatted, lint-clean `packages/sample/src/scratch.ts` succeeds with the file formatted. Undo the scratch commit with `git reset --hard HEAD~1` after `git log -1` shows it is the scratch commit.

## Task 6: Ahead-of-time binary — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5, 6.6
**Difficulty:** Hard
**Blocked by:** Task 5

**Files:**
- Modify: `apps/web/vite.config.ts`, `tests/repo/{web,lint-rules,format-scope}.test.ts`, `tests/web/executable.test.ts`, `AGENTS.md`, `openspec/specs/adapter-bun-fork/spec.md` (Purpose line only), `openspec/changes/upgrade-bun-1-5/measurements.md`

**Interfaces:**
- Consumes: the in-process adapter build of Task 3, `scripts/measure-binary.ts` of Task 1.

- [ ] **Step 1:** Keep a copy of the current binary in a temp directory for Steps 5 and 6.
- [ ] **Step 2:** In `web.test.ts`, add `the web binary is compiled ahead of time and ignores .env`: `vite.config.ts` contains `compile: { aot: true, autoloadDotenv: false }` and not `bytecode`. In `executable.test.ts`, add `a .env in the working directory is ignored`: write `LIVESPEC_LOG_LEVEL=verbose` to `.env` in a temp directory, start the server with that working directory (give `Launch` an optional `cwd` and spawn the binary by absolute path), and expect it to listen and answer `/_livespec/health` with 200. Run `task build:web` and both files; expected: both new tests fail, the second with `log.level must be one of`.
- [ ] **Step 3:** Set `buildOptions` as in Contracts, `task build:web`, run both files and `tests/web/telemetry`; expected: pass.
- [ ] **Step 4:** Install Chrome for Testing `chrome-headless-shell` 159.0.8154.59 for macOS in a temp directory, export `CHROME_HEADLESS_SHELL_PATH`, run `task e2e:playwright` and `task e2e:journeys:replay`; expected: exit 0 for both.
- [ ] **Step 5:** Rustrak check, for the old and the new binary: start each with a temp `LIVESPEC_DATA_DIR` and the project's DSN in `LIVESPEC_TELEMETRY_DSN`, open the page in a browser, then run in that page's console `fetch("/_app/remote/<hash>/raiseTestError", { method: "POST", headers: { "content-type": "application/json" }, body: '{"payload":""}' })`, where `<hash>` is `kitHash("src/routes/telemetry.remote.ts")` from `apps/web/remote-files-plugin.ts`. The browser SDK adds the page's trace. Expected for both: the error, the `http.server` transaction, the page load with the same trace id as the error, and the `unexpected server error` log line. Never commit the DSN.
- [ ] **Step 6:** Fill the `After` column of `measurements.md` with the same commands and load note as in Task 1, for both binaries on the same machine state.
- [ ] **Step 7:** If Step 4 or 5 fails only with the new binary, set `{ compile: { autoloadDotenv: false }, bytecode: true }`, drop "compiled ahead of time" and the scenario *Web build compiles ahead of time* from the delta, adjust the test and record the reason.
- [ ] **Step 8:** Update `AGENTS.md`: the binary reads no `.env`; replace the 403 note in the telemetry section with the binary steps of Step 5, and drop its sentence about Bun older than 1.4.6.
- [ ] **Step 8a (review follow-ups of Task 5):** in `lint-rules.test.ts`, the unknown-rule test also matches the heading pattern that the main doctor test refuses, through one shared constant; in `format-scope.test.ts`, an unformatted `notes.md` outside the ignored folders is reported.
- [ ] **Step 9:** Change 1.0.3 to 1.0.4 in the Purpose line of `openspec/specs/adapter-bun-fork/spec.md`; run `openspec validate --specs`; expected: no failure.
- [ ] **Step 10:** Run `task check` once and `task test:unit` three times in a row; expected: exit 0 each. Commit `perf(web): compile the livespec binary ahead of time`.

---

## Scenario → test

**repo-scaffold**

- Clean clone installs → `setup-bun` in `e2e.yml`; manual clean install in Task 4 Step 7
- Workspaces are discovered → `tests/repo/workspace.test.ts` (existing)
- Bun version is declared → `tests/repo/workspace.test.ts` (Task 2)
- Only the Bun lockfile exists → `tests/repo/workspace.test.ts` (existing)
- Lockfile pins SvelteKit 3 and Svelte 5 → `tests/repo/versions.test.ts` (existing)
- Declared versions are exact → `tests/repo/versions.test.ts` (Task 4)
- Lockfile drift fails install → Bun behaviour used by `setup-bun`; `tests/repo/ci.test.ts` pins the flag (existing)
- Alias with a range is refused → `tests/repo/versions.test.ts` `npm aliases need an exact version` (Task 4)
- Type error fails typecheck → `tests/repo/scripts.test.ts` (existing) and `tests/repo/web-typecheck.test.ts` (Task 4)
- Unchecked index access fails typecheck → `tests/repo/web-typecheck.test.ts` (Task 4); the root config sets the same option
- Svelte warning fails typecheck → `tests/repo/web-typecheck.test.ts` (Task 4)
- Design script type error fails typecheck → `tests/repo/scripts.test.ts` pins the `scripts/design` leaf (existing); its failure path is the typecheck-error fixture test
- Missing component import fails typecheck → `tests/repo/web-typecheck.test.ts` (Task 4)
- Lint error fails lint → `tests/repo/lint-rules.test.ts` (Task 5)
- Unformatted file fails format check → `tests/repo/format-scope.test.ts` (Task 5)
- Docs and license are not format-checked → `tests/repo/format-scope.test.ts` (Task 5)
- Lint error in a component script fails lint → `tests/repo/lint-rules.test.ts` (Task 5)
- Unformatted component is not reported → `tests/repo/format-scope.test.ts` (Task 5)
- No oxc packages → `tests/repo/versions.test.ts` (Task 5)
- Every configured rule runs → `tests/repo/lint-rules.test.ts` (Task 5)
- Lint result does not depend on an earlier typecheck → manual in Task 4 Step 7 (needs a clean install)

**ci-pipeline**

- Type error fails the fast check → `tests/repo/scripts.test.ts` (existing)
- Web check runs on TypeScript 7.1 → `tests/repo/web-typecheck.test.ts` (Task 4)
- Type checks are full checks → `tests/repo/scripts.test.ts` `type checks are never incremental` (Task 4)
- Push runs the tests → `tests/repo/hooks.test.ts` pins the hook (existing)
- Unformatted file is fixed on commit → manual in Task 5 Step 8
- Commit runs lint → manual in Task 5 Step 8
- Hook shape is guarded → `tests/repo/hooks.test.ts` (existing)

**adapter-bun-fork**

- Package is a workspace → `tests/repo/workspace.test.ts` (existing)
- Upstream license is kept → `packages/adapter-bun/test/upstream.test.ts` (Task 3)
- Vendored files pass the gate → `task lint:ts` and `task lint:format` in `task check`
- Entry receives handler and routes → `packages/adapter-bun/test/entry.test.ts` (Task 3)
- Entry owns the listener and extra routes → `tests/web/executable.test.ts` for port, health route and pages (existing); `routes` through `entry.test.ts` (Task 3)
- Entry sets the public origin → `packages/adapter-bun/test/handler.test.ts` (existing)
- Later entry origin replaces an earlier one → `packages/adapter-bun/test/handler.test.ts` (existing)
- paths.origin stays in effect → `packages/adapter-bun/test/handler.test.ts` (existing)
- Entry origin overrides the ORIGIN variable → `packages/adapter-bun/test/handler.test.ts` (existing)
- Invalid entry origin is refused → `packages/adapter-bun/test/handler.test.ts` (existing)
- Without a set origin the upstream derivation applies → `packages/adapter-bun/test/handler.test.ts` (existing)
- Without an entry the upstream server starts → `packages/adapter-bun/test/adapter.test.ts` (existing)
- Missing entry fails the build → `packages/adapter-bun/test/adapter.test.ts` (existing)
- Executable runs from an empty directory → `tests/web/executable.test.ts` (existing)
- Embedded static assets are served → `tests/web/executable.test.ts` (existing)
- Freshly written files are found → `packages/adapter-bun/test/compile.test.ts` (Task 3)
- Bundler errors are reported → `packages/adapter-bun/test/compile.test.ts` (existing)
- README documents the fork → `packages/adapter-bun/test/readme.test.ts` (Task 3)
- Upstream diff is reproducible → manual in Task 3 Step 7
- App entry chooses the port → `tests/web/executable.test.ts` (existing)
- App entry picks a free port by default → `tests/web/executable.test.ts` `listens on 4317 by default` (existing)
- Health route is served by the entry → `tests/web/executable.test.ts` (existing)
- Signal stops the server → `tests/web/executable.test.ts` (existing)
- Working directory .env is ignored → `tests/web/executable.test.ts` (Task 6)
- Working directory bunfig.toml is ignored → `tests/web/executable.test.ts` `a bunfig.toml in the working directory is ignored` (iteration 2)
- Web build compiles ahead of time → `tests/repo/web.test.ts` (Task 6)
- Reported error names its source → `tests/web/executable.test.ts` `a reported error names its source file` (Task 6)

**test-determinism**

- New meaning-carrying timer is refused → `tests/repo/test-determinism.test.ts` (existing)
- Write then exec is refused → `tests/repo/test-determinism.test.ts` (existing)
- Own web build in a test is refused → `tests/repo/test-determinism.test.ts` (existing)
- Freed port is refused → `tests/repo/test-determinism.test.ts` (existing)
- Unexplained timeout raise is refused → `tests/repo/test-determinism.test.ts` (existing)
- Stale baseline entry is refused → `tests/repo/test-determinism.test.ts` (existing)
- Fixture modes run at the default timeout → `tests/repo/test-determinism.test.ts` (existing)
- Wall-clock deadline in a timeout test is refused → `tests/repo/test-determinism.test.ts` (existing)
- Injected deadline is accepted → `tests/repo/test-determinism.test.ts` (existing)
- Timeout-only test is allowed with a reason → `tests/repo/test-determinism.test.ts` (existing)
- Nested task that may rebuild is refused → `tests/repo/test-determinism.test.ts` `nestedWebBuilds` (Task 1)
- Stale build stops the nested task → `tests/repo/prepared-build.test.ts` (Task 1)
