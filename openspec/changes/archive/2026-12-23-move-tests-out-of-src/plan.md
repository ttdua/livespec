# move-tests-out-of-src Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Package tests live in `packages/<name>/tests/`, `src/` is production only, and lint refuses test code there.

**Architecture:** Production files with test-like names are renamed first, and the lint rule is added to the existing plugin. One commit then moves the files and switches the configuration, because the pre-commit hook lints the whole repository. The guards follow in a later commit.

**Tech Stack:** Bun 1.5 (`bun test`, `bun lint`, `bun check`), go-task, lefthook, TypeScript.

## Global Constraints

- No logic change in tests or production code; only paths, configuration, guards and the new rule.
- `packages/adapter-bun/test/` and every other tracked file of that package except `.oxlintrc.json` stay as they are.
- `packages/orchestrator/src/runtime/harness.ts` is not edited.
- No entry is added to `lint/exceptions.json`. If one seems needed, stop and ask the owner.
- No timeout is raised and no retry is added.
- No new dependency. Root `tests/` does not move.
- English in code, comments, docs and commits. Commit without `--no-verify`.
- The move script stays outside the repository and is not committed.

## Review Focus

- A file under `src/` whose name only contains a test word (`latest.ts`, `contest.ts`, `testimony/x.ts`) → not reported. Pinned in Task 2.
- A test runner import inside a `.svelte` script → reported. Pinned in Task 2.
- An import without an extension (`"../testing"`) that points at a moved file → rewritten; type check fails otherwise. Pinned in Task 3 by `task lint:types`.
- A test that reads its own folder at run time → would pass on no files or fail. Pinned in Task 3 (`tea-config`, both `boundary` tests).
- One dead pattern among live ones in a guard → fails and names the pattern. Pinned in Task 4.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `livespec/no-test-code-in-src` | new | Lint rule without options. Active for paths matching `^(packages\|apps)/<name>/src/`. Reports on the program node when the path after `src/` is test-like (changed in Task 2 from the whole path, so a package named `test` or `fakes` is not reported for every file), and on each import, dynamic import or re-export of `bun:test`. Messages: `Test code in a production folder; move it to <folder>.` and `bun:test in production code; move the test to <folder>.` `<folder>` is `packages/<name>/tests/`, `packages/adapter-bun/test/` or `tests/<name>/` for apps | no |
| `settings.livespec.testFiles` and `overrides[0].files` in `.oxlintrc.json` | modified | Both exactly `["packages/*/tests/**", "packages/*/scripts/**", "tests/**", "e2e/**", "e2e.config.ts", "playwright.config.ts", "scripts/**", "crates/*/tests/**"]` | no |
| `packages/adapter-bun/.oxlintrc.json` | modified | `testFiles: ["packages/adapter-bun/test/**"]`; `overrides: [{ files: ["test/**"], rules }]` where `rules` equals `overrides[0].rules` of the root file | no |
| `exports` of the packages with `/fakes` or `/testing` | modified | Subpaths unchanged; targets `./tests/fakes/index.ts`, and `./tests/testing/index.ts` or `./tests/testing.ts` | subpaths yes, unchanged |
| `repoFiles` in `tests/repo/helpers.ts` | new | `repoFiles(patterns: readonly string[]): Promise<string[]>`: sorted, unique paths relative to `ROOT`, without `node_modules/`; throws `no file matches <pattern>` when any single pattern matches nothing outside `node_modules/`. Callers list folders as separate patterns, not in braces (changed after the Task 4 review) | no |
| `lintTree` in `tests/repo/lint-rules.test.ts` | new | `lintTree(config: Record<string, unknown>, files: Record<string, string>): Promise<string[]>`: writes the files and the config to a temporary folder, lints there, returns the sorted lines that contain `[Error/` | no |

---

## Task 1: Name production files as production — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Rename: `packages/contracts/src/ports/{logger,tracer}/fake.ts` → `noop.ts`, `fake.test.ts` → `noop.test.ts`
- Modify: `packages/contracts/src/system/index.ts`, `packages/contracts/src/fakes/index.ts`
- Rename: `apps/web/src/lib/features/settings/server/spec-init.fake.ts` → `apps/web/src/lib/features/dev-fixture/server/in-memory-spec-init.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/server/fixture-spec-init.ts`, `tests/web/settings/spec-init.test.ts`

The existing tests cover these files; exported names do not change, so no new test is needed.

- [ ] **Step 1:** Rename the four `contracts` files with `git mv` and update every import of `logger/fake.ts` and `tracer/fake.ts` (`grep -rnE '(logger|tracer)/fake\.ts' packages apps tests`), and `./fake.ts` in the two renamed tests.
- [ ] **Step 2:** Rename the web file with `git mv`. In it, import `spec-init.ts` through `#lib/features/settings/server/spec-init.ts`. `fixture-spec-init.ts` imports `./in-memory-spec-init.ts`; the web test uses the new relative path. Keep the class name `InMemorySpecInit`.
- [ ] **Step 3:** Run `bun test packages/contracts tests/web/settings/spec-init.test.ts` and `task lint:types`. Expected: all pass.
- [ ] **Step 4:** Commit: `refactor(contracts): name the no-op logger and tracer files for what they are`.

---

## Task 2: Lint rule against test code in production folders — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `scripts/lint/livespec-plugin.ts`
- Test: `tests/repo/lint-rules.test.ts`

**Interfaces:**
- Produces: `livespec/no-test-code-in-src` and `lintTree` (see Contracts), used by Task 3.

- [ ] **Step 1:** Add `lintTree`. It uses `mkdtemp` in the system temp folder, resolves it with `realpath` (macOS links `/var`), registers it in the existing `dirs` cleanup, writes `.oxlintrc.json` and an empty `lint/exceptions.json` (`[]`), and runs `bun lint --no-script -f unix -c .oxlintrc.json .` there.
- [ ] **Step 2:** Add the failing tests with a config of `{ jsPlugins: [<ROOT>/scripts/lint/livespec-plugin.ts], rules: { "livespec/no-test-code-in-src": "error" } }`. Unless noted, a file holds `export const a = 1;`:

  ```ts
  test("test code in a production folder is refused with the folder it belongs in", …)
  // packages/a/src/x.test.ts, x.spec.ts, x.fake.ts, fake.ts, testing.ts, testkit.ts,
  // test-support.ts, x-test-kit.ts, fake.tsx, testing.mjs, testing/x.ts, fakes/x.ts, test/x.ts, tests/x.ts, test-support/x.ts:
  //   each one line, ending in "move it to packages/a/tests/. [Error/livespec(no-test-code-in-src)]"
  // apps/web/src/lib/fakes/x.ts      → "move it to tests/web/."
  // packages/adapter-bun/src/x.test.ts → "move it to packages/adapter-bun/test/."

  test("a bun:test import in a production folder is refused", …)
  // packages/a/src/i.ts  import { test } from "bun:test"; test("a", () => {});
  // packages/a/src/d.ts  export const m = import("bun:test");
  // packages/a/src/r.ts  export { test } from "bun:test";
  // packages/a/src/s.ts  export * from "bun:test";
  // apps/web/src/Q.svelte with the first line inside <script lang="ts">
  //   each one line with "bun:test in production code"

  test("ordinary names and test folders are not reported", …)
  // packages/a/src/{harness,latest,contest,noop}.ts, packages/a/src/testimony/x.ts,
  // packages/a/tests/x.test.ts and packages/adapter-bun/test/x.test.ts importing bun:test → []
  ```

- [ ] **Step 3:** Run `bun test tests/repo/lint-rules.test.ts`. Expected: the first two new tests fail because the rule does not exist.
- [ ] **Step 4:** Add the rule to the plugin in its own section, next to the other two, with a JSDoc line in the file header. Path test, after `relative(context.cwd, context.filename)`:

  ```ts
  const TEST_NAME =
    /\.(?:test|spec|fake)\.[cm]?[jt]sx?$|\/(?:test|tests|testing|fakes|test-support)\/|\/(?:testing|test-support|testkit|fake)\.[cm]?[jt]sx?$|-test-kit\.[cm]?[jt]sx?$/;
  ```

  Visit `Program`, `ImportDeclaration`, `ExportAllDeclaration`, `ExportNamedDeclaration` and `ImportExpression`. Do not add the rule to `.oxlintrc.json` yet: the tests are still in `src/`.
- [ ] **Step 5:** Run the test file again and `task lint:ts`. Expected: pass.
- [ ] **Step 6:** Commit: `feat(lint): add a rule against test code in production folders`.

---

## Task 3: Move the test code — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5, 3.6
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Move: 792 files from `packages/*/src` and `packages/*/test` to `packages/*/tests` (not `adapter-bun`)
- Create: `tests/repo/package-layout.test.ts`
- Modify: `packages/*/package.json` (`exports`), importers under `tests/web`, `.oxlintrc.json`, `packages/adapter-bun/.oxlintrc.json`, `.oxfmtrc.json`, `.gitignore`, `tsconfig.json`, `Taskfile.yml`, `crates/pi-acp/src/scrub.rs`, `crates/pi-acp/tests/steering.rs`, `packages/forge/README.md`, `packages/forge/scripts/record-gitea.ts`, `tests/repo/{timer-allow-list,deadline-allow-list}.ts`, `tests/repo/timeout-baseline.json`, `tests/repo/hook-env.test.ts`, `tests/repo/scripts.test.ts`, `tests/repo/lint-rules.test.ts`, `tests/repo/contracts-guard.test.ts`, `tests/repo/test-determinism.test.ts`

**Interfaces:**
- Consumes: `livespec/no-test-code-in-src`, `lintTree`.
- Produces: the final layout that Tasks 4 and 5 scan.

- [ ] **Step 1: Baseline.** Run `task test:unit -- --reporter=junit --reporter-outfile=/tmp/276-before.xml`. A known flaky ACP failure does not matter; the list of tests does.
- [ ] **Step 2: Failing tests.** In `tests/repo/package-layout.test.ts`:
  - `"package test entries resolve to tests/"`: for each `packages/*/package.json`, every `exports` key `./fakes` or `./testing` has a target that starts with `./tests/` and exists, and no other target does. Assert that at least one entry was checked.
  - `"no package but the fork has a test/ folder"`: the packages with tracked files under `packages/*/test/` equal `["packages/adapter-bun"]`.
  - `"package tests are type checked"`: `include` of `tsconfig.json` contains `packages/*/src`, `packages/*/tests` and `packages/adapter-bun/test`, and not `packages/*/test`.

  In `tests/repo/lint-rules.test.ts`:
  - `"no lint pattern can turn a file in src into test code"`: both lists of `.oxlintrc.json` equal the contract value, and no pattern (`matchesGlob`) matches any of `packages/a/src/x.test.ts`, `packages/a/src/harness.ts`, `packages/a/src/scripts/x.ts`, `packages/a/src/testing/x.ts`, `apps/web/src/lib/fakes/x.ts`.
  - `"a file name does not relax the rules"`: `lintTree` with the real `.oxlintrc.json` (its `jsPlugins` made absolute) and `const m = new Map<string, string>();\nexport const x = m.get("a")!;\n` in `packages/a/src/harness.ts` and in `packages/a/tests/x.ts`. Exactly one finding, `no-non-null-assertion` in `harness.ts`.

  - `"the fork's tests get the same relaxed rules"`: `overrides` and `testFiles` of `packages/adapter-bun/.oxlintrc.json` equal the contract value, with `rules` compared to the root file.

  In `tests/repo/scripts.test.ts`, add `packages/*/tests/**` and `packages/adapter-bun/test/**` to the expected `lint:types:root` sources. Run the three files; the new tests fail.
- [ ] **Step 3: Move.** Save this script outside the repository, for example `/tmp/move-tests.ts`, and run it once from the repository root with a clean tree. Expected output: `moved 792 files`; another number is fine only if `main` gained or lost test files.

  ```ts
  import { Glob } from "bun";
  import { mkdirSync, renameSync } from "node:fs";
  import { dirname, relative, resolve } from "node:path";
  const SUPPORT = ["**/*.test.ts","**/testing/**","**/testing.ts","**/fakes/**","**/fake.ts","**/test-support/**","**/test-support.ts","**/testkit.ts","**/*-test-kit.ts","**/harness.ts","**/smoke/**","**/domain/fixtures/**","**/scrub.vectors.json","**/in-memory-repository.ts"].map((p) => new Glob(p));
  const target = (f: string) => {
    if (f.startsWith("packages/adapter-bun/") || f === "packages/orchestrator/src/runtime/harness.ts") return undefined;
    if (/^packages\/[^/]+\/test\//.test(f)) return f.replace("/test/", "/tests/");
    if (/^packages\/[^/]+\/src\//.test(f) && SUPPORT.some((g) => g.match(f))) return f.replace("/src/", "/tests/");
    return undefined;
  };
  const files = Bun.spawnSync(["git", "ls-files"]).stdout.toString().trim().split("\n");
  const moves = new Map(files.flatMap((f) => { const t = target(f); return t === undefined ? [] : [[f, t] as const]; }));
  if (new Set(moves.values()).size !== moves.size) throw new Error("two files share a target");
  const SPEC = /(\bfrom\s*|\bimport\s*\(?\s*|new URL\(\s*|import\.meta\.dir,\s*)(["'])(\.\.?\/[^"']*)\2/g;
  for (const f of files.filter((f) => /\.(ts|js|svelte)$/.test(f) && !f.startsWith("packages/adapter-bun/") && !f.startsWith("tests/repo/fixtures/remote-files/"))) {
    const text = await Bun.file(f).text(); const home = moves.get(f) ?? f;
    const next = text.replace(SPEC, (all, lead, q, spec) => {
      const old = relative(process.cwd(), resolve(dirname(f), spec));
      const now = moves.get(old) ?? moves.get(`${old}.ts`)?.replace(/\.ts$/, "") ?? old.replace(/^(packages\/(?!adapter-bun\/)[^/]+)\/test(?=\/|$)/, "$1/tests");
      if (home === f && now === old) return all;
      let rel = relative(dirname(home), now); if (!rel.startsWith(".")) rel = `./${rel}`; if (spec.endsWith("/")) rel += "/";
      return lead + q + rel + q;
    });
    if (next !== text) await Bun.write(f, next);
  }
  for (const [f, t] of moves) { mkdirSync(dirname(t), { recursive: true }); renameSync(f, t); }
  for (const p of files.filter((f) => /^packages\/[^/]+\/package\.json$/.test(f))) { const t = await Bun.file(p).text(); const n = t.replaceAll(/"\.\/src\/(fakes|testing)(?=[/.])/g, '"./tests/$1'); if (n !== t) await Bun.write(p, n); }
  console.log(`moved ${moves.size} files`);
  ```

- [ ] **Step 4: Paths the script does not cover.**
  - `packages/forge/tests/adapters/tea-config.test.ts` reads `../../src/adapters/tea-config.ts`.
  - `packages/repo-git/tests/workspace/boundary.test.ts` scans `../../src/workspace` instead of its own folder.
  - `packages/repo-git/tests/specs-export/boundary.test.ts` globs `{src,tests}/**/*.ts`.
  - `crates/pi-acp/src/scrub.rs` (doc comment and `include_str!`) uses `packages/telemetry/tests/scrub.vectors.json`; `crates/pi-acp/tests/steering.rs` uses `packages/session-pool/tests/testing/fixtures/`.
  - `packages/forge/README.md` (both fixture paths and the contract test path) and the header comment of `packages/forge/scripts/record-gitea.ts` use `packages/forge/tests/`.
- [ ] **Step 5: Configuration.**
  - `.oxlintrc.json` and `packages/adapter-bun/.oxlintrc.json` as in Contracts; add `"livespec/no-test-code-in-src": "error"` to the root `rules`.
  - `tsconfig.json`: replace `packages/*/test` with `packages/*/tests` and `packages/adapter-bun/test`.
  - `Taskfile.yml`: the same replacement in the sources of `lint:types:root`; `test:smoke` runs `packages/session-pool/tests/acp/smoke`.
  - `.oxfmtrc.json`: `packages/durable-docs/tests/domain/fixtures/**` and `packages/forge/tests/fixtures/**`. `.gitignore`: `packages/forge/tests/fixtures/github/*.tmp`.
- [ ] **Step 6: Lists and the two guards that would break.** In `timer-allow-list.ts`, `deadline-allow-list.ts`, `timeout-baseline.json` and `hook-env.test.ts`, change `packages/<name>/src/…` and `packages/<name>/test/…` to `packages/<name>/tests/…`, except `packages/adapter-bun/test/…`. In `test-determinism.test.ts`, R1 replaces its three `packages/` patterns with `packages/*/tests/testing/**/*.ts`, `packages/*/tests/fakes/**/*.ts` and `packages/*/tests/fixtures/**/*.ts`, and R8 uses `packages/*/{test,tests}/**/*.ts`; Task 4 widens R1. In `contracts-guard.test.ts`, `loadSources` scans `packages/contracts/{src,tests}/**/*.ts`, `ENTRIES` is `["src/index.ts", "tests/fakes/index.ts", "src/system/index.ts", "src/app/index.ts"]`, and `reachable` starts its queue from `packages/contracts/${entry}` instead of `${SRC}${entry}`.
- [ ] **Step 7:** Run `task fmt`, then `task lint`, then `task test`. Expected: pass; `harness.ts` has no finding. If an ACP test fails, run that file alone three times and record the result.
- [ ] **Step 8: Compare.** Run Step 1 again into `/tmp/276-after.xml`. Each `<testcase>` carries `file`, `classname` and `name` attributes. From both files build the list of these three, with `packages/<name>/{src,test}/` in the first list mapped to `packages/<name>/tests/` except for `adapter-bun`, sort and diff. Expected: only lines added, and only the tests from Step 2. Put both totals and the diff in the task report.
- [x] **Added after review:** eight files that only tests reach but whose names do not show it moved by hand: `packages/contracts/src/ports/git/parts/{commit-graph,merge-trees,remotes,working-tree}.ts`, `packages/contracts/src/ports/forge/parts/{issue-store,pull-store}.ts`, `packages/store/src/test-store.ts` and `packages/prompts/src/texts.ts`.
- [ ] **Step 9:** Check that `git diff --cached -M50 --name-status` shows renames (one very short file may show as an add and a delete). Commit: `refactor(repo-scaffold): move package tests out of src`.

---

## Task 4: Path-based guards — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Modify: `tests/repo/helpers.ts`, `tests/repo/test-determinism.test.ts`, `tests/repo/timer-allow-list.ts`, `tests/repo/{contracts,di,requests,reviews,units,orchestrator,client-store-import}-guard.test.ts`, `tests/repo/{changes,shapings,orchestrator}-entries.test.ts`, `tests/repo/{config-env,loopback-servers,web,e2e-port,remote-files}.test.ts`
- Create: `tests/repo/helpers.test.ts`

**Interfaces:**
- Produces: `repoFiles` (see Contracts).

- [ ] **Step 1: Failing tests.** In `tests/repo/helpers.test.ts`: `repoFiles(["packages/sample/src/*.ts"])` resolves to `["packages/sample/src/index.ts"]`; `repoFiles(["packages/sample/src/*.ts", "packages/sample/none/*.ts"])` rejects with `no file matches packages/sample/none/*.ts`. In `orchestrator-guard.test.ts`, the test about pi imports expects a file under `src/testing/` to be reported and one under `src/runtime/` to be fine. Run both; they fail.
- [ ] **Step 2:** Implement `repoFiles`. Use it for the repository scan in every file listed above, and remove the length checks it makes redundant. In `test-determinism.test.ts` it replaces the scan in `load` and the check in `loadNonEmpty`. `remote-files.test.ts` only adds a call with `apps/web/src/**/*.remote.ts` before the check of the real tree.
- [ ] **Step 3: Timer guard.** R1 replaces its `packages/` patterns with `packages/*/tests/**/*.ts` and `packages/adapter-bun/test/**/*.ts`, and keeps its `isTestFile` exclusion, so `*.test.ts` files stay out. `SHARED_SOURCES` replaces `**/testing/**/*.ts` with the same two patterns. Run the file: R1 names exactly five calls. Add them to `TIMER_ALLOWED`:

  | File | `line` | Reason |
  |---|---|---|
  | `packages/contracts/tests/ports/timers/fake.ts` | `setTimeout(fn: () => void, _ms: number): TimerHandle {` | declares the `setTimeout` method of `ManualTimers`; starts no timer |
  | `packages/forge/tests/support/cassette.ts` | `const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));` | record mode only: the default pause for a real forge's eventually consistent lists |
  | `packages/forge/tests/support/cassette.ts` | `if (settleMs > 0 && sent.method !== "GET") await sleep(settleMs);` | record mode only: the one use of that pause; replay never waits |
  | `packages/session-pool/tests/acp/smoke/support.ts` | `for (let waited = 0; find() === undefined && waited < ms; waited += 50) await Bun.sleep(50);` | `waitForTurnEnd` poll of a real agent, bounded by `ms` |
  | `packages/session-pool/tests/acp/test-support.ts` | `for (let i = 0; i < ms / 10 && !predicate(); i++) await Bun.sleep(10);` | `until` poll, bounded by an iteration count |

  Each entry has `count: 1`. Any other call is a finding: stop and report it.
- [ ] **Step 4: Reach of the other guards** (design decision 6):
  - `di-guard`: `packages/*/{src,tests}/**/*.ts`.
  - `requests-guard`, user entry check: `packages/*/{src,tests}/**/*.ts` plus the web pattern.
  - `reviews-guard` and `units-guard`: scan `packages/<name>/{src,tests}/**/*.ts`, and the finder skips only paths outside `packages/<name>/` (today it skips paths outside `SRC`, which would hide `tests/`). The package ban applies to every file, domain purity only under `src/domain/`.
  - `orchestrator-guard`: `MAY_USE_PI` is `src/runtime/` only. The guard scans `src/`; the spec also allows `packages/orchestrator/tests/`, which it does not scan.
  - Every other guard about production code keeps scanning `src/`.
- [ ] **Step 5:** Run `bun test tests/repo`. Expected: pass.
- [ ] **Step 6: Planted violations.** For each row, create the file, run the test, see it fail and name the file, then delete the file. Record guard, planted file and failure line in the task report; `apply.md` keeps the table.

  | Guard | Planted file | Content |
  |---|---|---|
  | domain purity of `changes`, `decider-system-one`, `inputs`, `mcp`, `mcp-library`, `model-pools`, `orchestrator`, `projects`, `references`, `requests`, `reviews`, `scouts`, `session-pool`, `shapings`, `skills`, `units`, `usage` | `packages/<name>/src/domain/planted.ts` | `export const t = Date.now();` |
  | `decider`, `prompts` | `packages/<name>/src/planted.ts` | the same |
  | `contracts` | `packages/contracts/tests/ports/planted.ts` | the same |
  | `di` | `packages/store/tests/planted.ts` | `import "@livespec/di";` |
  | `requests`, user entry | `packages/mcp/tests/planted.ts` | `import "@livespec/requests/user";` |
  | `reviews`, `units`, package ban | `packages/<name>/tests/planted.ts` | `import "@livespec/changes";` |
  | `orchestrator`, pi imports | `packages/orchestrator/src/server/planted.ts` | `import "@earendil-works/pi-durable";` |
  | `orchestrator-entries` | `packages/store/src/planted.ts` | `import "@livespec/orchestrator/runtime";` |
  | `changes-entries`, `shapings-entries` | `packages/<name>/src/planted.ts` | `import "@livespec/packs";` |
  | `client-store-import` | `apps/web/src/lib/features/settings/domain/planted.ts` | `import { x } from "@livespec/projects";` |
  | `config-env` | `packages/store/src/planted.ts` | `export const e = process.env;` |
  | `loopback-servers` | `packages/store/tests/planted.ts` | `Bun.serve({ port: 0 });` |
  | `web` | `apps/web/src/planted.ts` | `import x from "$lib";` |
  | `e2e-port` | `tests/e2e/planted.ts` | `export const u = "127.0.0.1:4399";` |
  | `remote-files` | `apps/web/src/lib/planted.remote.ts` | `export const a = 1;` |
  | R1 | `packages/units/tests/server/planted.ts` | `setTimeout(() => {}, 1);` |
  | R2 | `packages/units/tests/planted.test.ts` | `const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }); server.stop(); await fetch(server.url);` |
  | R3 | the same file | `chmodSync(path, 0o755); Bun.spawn([path]);` |
  | R4 | the same file | `test("x", () => {}, 20000);` |
  | R5 | `tests/e2e/planted.ts` | `page.waitForTimeout(1);` |
  | R6 | `packages/units/tests/planted.test.ts` | `test("x", async () => { const r = await probe({ timeoutMs: 200 }); expect(r.timedOut).toBe(true); });` |
  | R7 | `tests/web/planted.ts` | `Bun.spawn(["bun", "run", "--filter", "@livespec/web", "build"]);` |
  | R8 | `packages/units/tests/planted.ts` | `Bun.spawnSync(["git", "init"], { env: { ...process.env } });` |

- [ ] **Step 7:** `git status --short` shows no planted file. Commit: `test(test-determinism): guards follow the moved tests and refuse dead patterns`.

---

## Task 5: Contributor rules and final check — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Easy
**Blocked by:** Task 4

**Files:**
- Modify: `AGENTS.md`, `tests/repo/agents-md.test.ts`

- [ ] **Step 1: Failing test** `"Test location rule"` in `agents-md.test.ts`: `AGENTS.md` contains `packages/<name>/tests/`, `production only`, `packages/adapter-bun/test/` and `livespec/no-test-code-in-src`. Run it; it fails.
- [ ] **Step 2:** Edit `AGENTS.md`:
  - Layout: `` `packages/*`: shared packages (`@livespec/<name>`); `src/` is production only, tests, fakes and contract suites live in `packages/<name>/tests/`, mirroring `src/` ``.
  - Layout, `scripts/lint`: it also holds the repository's own rules, `livespec/no-test-code-in-src` among them.
  - Conventions, new line: never put test code under `packages/*/src` or `apps/*/src`; the lint rule `livespec/no-test-code-in-src` stops the commit. Tests of `apps/web` live in `tests/web/`. The fork keeps `packages/adapter-bun/test/`.
  - Conventions, the line about strict lint: test code is selected by folder (`testFiles` in `.oxlintrc.json`), never by file name.
- [ ] **Step 3:** Run the test and commit: `docs: state where package tests live`.
- [ ] **Step 4: Hook.** With the hooks installed (`task setup`), create `packages/sample/src/planted.test.ts` with `export const a = 1;`, `git add` it and run `git commit -m planted`. Expected: non-zero exit, the output names the file and `packages/sample/tests/`, and `git log -1` is unchanged. Unstage and delete the file.
- [ ] **Step 5: Type check.** Create `packages/sample/tests/planted.ts` with `export const a: number = "x";`, run `task lint:types`, see it fail and name the file, delete it. Repeat with `packages/adapter-bun/test/planted.ts`.
- [ ] **Step 6: Old paths.** Run `git grep -nE 'packages/[a-z-]+/(test/|src/((testing|fakes)[/.]|.*(\.test\.|test-support|testkit|test-kit|/smoke|domain/fixtures|scrub\.vectors|in-memory-repository)))' -- ':!openspec' ':!docs' ':!packages/adapter-bun'`. Expected: only lines in other files that name `packages/adapter-bun/test/` (such as `tsconfig.json` and `Taskfile.yml`), and the made-up paths in the tests of lint and guards.
- [ ] **Step 7:** Run `task check`. Expected: exit 0. Record the output summary and the results of Steps 4 to 6 in the task report.

---

## Scenario → test

**repo-scaffold**

- Type error fails typecheck → `scripts.test.ts` "type error fails the fast check and names the file" (existing)
- Design script type error fails typecheck → existing coverage of `lint:types:design`, unchanged
- Missing component import fails typecheck → `web-typecheck.test.ts` (existing)
- Unchecked index access fails typecheck → strict options in `tsconfig.json`, unchanged
- Svelte warning fails typecheck → `lint:types:web`, unchanged
- Type error in a package test fails typecheck → `package-layout.test.ts` "package tests are type checked" checks the configuration; Task 5 Step 5 shows the failure by hand
- Sample package test runs; Failing test fails the run → `task test:unit`, unchanged
- Package test entries resolve → `package-layout.test.ts` "package test entries resolve to tests/"; the `*-entries.test.ts` files
- Lint error fails lint; Unformatted file fails format check; Docs and license are not format-checked; Lint error in a component script fails lint; Unformatted component is not reported; No oxc packages; Every configured rule runs; Lint result does not depend on an earlier typecheck → existing tests in `lint-rules.test.ts`, `format-scope.test.ts` and `versions.test.ts`, unchanged
- A file name does not relax the rules → `lint-rules.test.ts` "a file name does not relax the rules" and "no lint pattern can turn a file in src into test code"
- Test file in a production folder is refused → `lint-rules.test.ts` "test code in a production folder is refused with the folder it belongs in"
- Test runner import in a production folder is refused → `lint-rules.test.ts` "a bun:test import in a production folder is refused"
- Commit with a test in a production folder is stopped → `hooks.test.ts` (existing) checks that pre-commit runs `task lint`; Task 5 Step 4 shows the stopped commit by hand
- Test code stays free in its own folder → `lint-rules.test.ts` "ordinary names and test folders are not reported" and "a file name does not relax the rules"; `task lint:ts` over `packages/adapter-bun/test/`
- Generated and local files stay untracked; Example env file is not ignored → `gitignore.test.ts` (existing)
- AGENTS.md names the commands; AGENTS.md names layout and conventions; Flaky test rule → `agents-md.test.ts` (existing)
- Test location rule → `agents-md.test.ts` "Test location rule"

**test-determinism** (all in `tests/repo/test-determinism.test.ts`)

- New meaning-carrying timer is refused; Timer in a test helper outside the usual folders is refused → R1; Task 4 Step 6
- Write then exec is refused → R3
- Own web build in a test is refused; Nested task that may rebuild is refused → R7
- Stale build stops the nested task → `prepared-build.test.ts` (existing)
- Freed port is refused → R2
- Unexplained timeout raise is refused; Stale baseline entry is refused; Fixture modes run at the default timeout → R4
- Wall-clock deadline in a timeout test is refused; Injected deadline is accepted; Timeout-only test is allowed with a reason → R6
- Guard pattern without files is refused → `helpers.test.ts`; every rule loads its files through `repoFiles`

**orchestrator**

- Guard holds → `orchestrator-guard.test.ts`
