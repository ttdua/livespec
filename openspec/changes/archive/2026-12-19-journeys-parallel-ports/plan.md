# Journeys and Playwright on parallel ports: implementation plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`user-journeys`, `repo-scaffold`) and `design.md`.

**Goal:** two worktrees run `bun run test:e2e` and `bun run test:journeys:replay` at the same time, both green, with CI and the committed journey cache unchanged.

**Architecture:** journeys declare a port-`0` `app.url`, so e2e Army assigns a free port per run, and they pin `app.identity` to the recorded origin so cache keys keep matching. Playwright reads one port from `LIVESPEC_E2E_PORT` (default 4399) through a small validated helper. Tests inherit the project `baseURL` and no longer hardcode the origin.

**Tech Stack:** Bun (`bun test`), e2e Army `e2e` 0.26.1 / `@e2e-dev/web` 0.17.2, `@playwright/test`, TypeScript.

## Global Constraints

- Bun only. Pin exact versions and add no new dependency (`node:crypto` and `Bun.Glob` are enough).
- English in code, docs and commits. TDD: the failing test comes first.
- Do not modify `.e2e/cache/`. Leave CI workflows and the scripts in `package.json` untouched.
- Lint is strict for production code. `tests/repo/**` and `tests/e2e/**` match the relaxed `testFiles` globs only where `.oxlintrc.json` says so. Add no suppressions.
- The identity string is exactly `http://127.0.0.1:4410/`, with the trailing slash.

## Review Focus

- `LIVESPEC_E2E_PORT=" 4500 "` (surrounding whitespace) → treat as 4500 (trimmed). Pin it in the `e2ePort` tests.
- `LIVESPEC_E2E_PORT="4500x"` or `"0x10"` → error naming the variable, never a silent `parseInt` prefix. Pin it with `4500x`.
- A later edit that sets another `environment` → a different key. `journeyApp` declares `environment: "test"` explicitly, and the test digests that field.
- The identity without a trailing slash → digest mismatch. The digest test against every cache file catches it.
- `reuseExisting` left in, or `--port 4410` left in the args → the config refuses it or the port collides. The repo test checks the args.
- A `browser.newContext({ … })` that passes other options (`colorScheme`) still inherits `baseURL`. `theme.e2e.ts` already relies on this, so leave it as is.

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `journeyApp` (`e2e/app.ts`) | new | `export const journeyApp = { url: "http://127.0.0.1:0", identity: "http://127.0.0.1:4410/", environment: "test", command: { executable: "bun", args: ["run","--cwd","apps/web","dev","--host","127.0.0.1","--port","{port}","--strictPort"], inheritEnv: ["LIVESPEC_DATA_DIR"], env: { LIVESPEC_DEV_FIXTURE: "1", LIVESPEC_NOTIFICATIONS_DESKTOP: "0" }, log: ".e2e/logs/app.log" } } satisfies TargetApp` (`TargetApp` from `e2e`) | no |
| `e2ePort` (`tests/e2e/support/port.ts`) | new | `export function e2ePort(env?: NodeJS.ProcessEnv): number`. Default `process.env`; unset or blank → `4399`; trimmed `/^\d+$/` in 1–65535 → that number; otherwise `throw new Error("LIVESPEC_E2E_PORT must be an integer between 1 and 65535, got \"<raw>\"")` | no |
| `LIVESPEC_E2E_PORT` env var | new | optional integer 1–65535; read by `playwright.config.ts` only | yes (documented developer env var) |
| `e2e.config.ts` `targets[0].app` | modified | `app: journeyApp` (was the inline fixed-4410 block with `reuseExisting: true`) | no |

---

## Task 1: Journeys on a free port with a pinned identity — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `e2e/app.ts`
- Modify: `e2e.config.ts`, `tests/repo/journeys.test.ts`

**Interfaces:** Produces `journeyApp` (Contracts).

- [ ] **Step 1: Write the failing tests** in `tests/repo/journeys.test.ts`, importing `journeyApp` from `../../e2e/app.ts` (keep the `.ts` extension):
  - `test("journeys ask for a free port and never reuse a running server")`:
    - `expect(new URL(journeyApp.url).port).toBe("0")` (note: `new URL("http://127.0.0.1:0").port` is `"0"`)
    - `expect(journeyApp.command.args).toEqual(["run","--cwd","apps/web","dev","--host","127.0.0.1","--port","{port}","--strictPort"])`
    - `expect("reuseExisting" in journeyApp.command).toBe(false)`
  - `test("the pinned identity keys every committed cache entry")`:
    - expect `journeyApp.environment` to be `"test"`, then compute `createHash("sha256").update(JSON.stringify({ environment: journeyApp.environment, identity: journeyApp.identity })).digest("hex")`
    - scan `.e2e/cache/*.json` with `Bun.Glob`
    - expect at least one file
    - for each file, expect `payload.keyedBy.appIdentity` to equal the digest; on mismatch, report the failing file name in the `expect` value
- [ ] **Step 2: Run** `bun test tests/repo/journeys.test.ts`. Expected: FAIL (cannot resolve `e2e/app.ts`).
- [ ] **Step 3: Create `e2e/app.ts`** with `journeyApp` exactly as in Contracts. Add a short doc comment covering two points:
  - port 0 means a free port per run
  - the identity keeps the recorded cache keys, and `reuseExisting` is incompatible with port 0
- [ ] **Step 4: Update `e2e.config.ts`.** Import `journeyApp` and set `app: journeyApp` on the `web` target.
- [ ] **Step 5: Run** `bun test tests/repo/journeys.test.ts` and `bun run typecheck`. Expected: PASS.
- [ ] **Step 6: Replay.**
  - Run `bun run test:journeys:replay`. Expected: every journey passes.
  - Run `git status --porcelain .e2e/cache`. Expected: empty.
- [ ] **Step 7: Commit** `test(journeys): run journeys on a free port with a pinned cache identity`.

---

## Task 2: Playwright port from LIVESPEC_E2E_PORT — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `tests/e2e/support/port.ts`, `tests/repo/e2e-port.test.ts`
- Modify: `playwright.config.ts`, `tests/e2e/board-actions.e2e.ts`, `tests/e2e/connections.e2e.ts`, `tests/e2e/projects.e2e.ts`, `tests/e2e/reference-chips.e2e.ts`, `tests/e2e/request-count.e2e.ts`, `tests/e2e/settings.e2e.ts`, `tests/e2e/specs-request-count.e2e.ts`, `tests/e2e/support/request-count.ts`

**Interfaces:** Produces `e2ePort` (Contracts).

- [ ] **Step 1: Write the failing tests** in `tests/repo/e2e-port.test.ts`:
  - `e2ePort({})` → `4399`
  - `e2ePort({ LIVESPEC_E2E_PORT: "  " })` → `4399`
  - `e2ePort({ LIVESPEC_E2E_PORT: "4500" })` → `4500`
  - `e2ePort({ LIVESPEC_E2E_PORT: " 4500 " })` → `4500`
  - for each of `"abc"`, `"45.5"`, `"4500x"`, `"0"`, `"70000"`: `expect(() => e2ePort(...)).toThrow("LIVESPEC_E2E_PORT")`
  - `test("Playwright tests do not hardcode the app origin")`: scan `tests/e2e/**/*.ts` and expect the list of files containing `127.0.0.1:4399` to equal `[]`
- [ ] **Step 2: Run** `bun test tests/repo/e2e-port.test.ts`. Expected: FAIL (missing module).
- [ ] **Step 3: Implement `e2ePort`** in `tests/e2e/support/port.ts` per Contracts. Keep the literal origin string `127.0.0.1:4399` out of this file and its comments; the bare default `4399` is fine.
- [ ] **Step 4: Update `playwright.config.ts`.** Import `e2ePort` from `./tests/e2e/support/port.ts` (with the `.ts` extension; the config is outside the tsconfig `include`, so a wrong path only shows at `test:e2e`).
  - Add `const port = e2ePort();` and `const baseURL = \`http://127.0.0.1:${port}\`;`.
  - Use them for:
    - the `webServer.command`: `` `bun run --cwd apps/web dev --host 127.0.0.1 --port ${port} --strictPort` ``
    - `webServer.url`: `` `${baseURL}/` ``
    - the `dev` project's `use.baseURL`
- [ ] **Step 5: Drop the hardcoded origin.** In the eight call sites, replace `browser.newContext({ baseURL: "http://127.0.0.1:4399" })` with `browser.newContext()`. Playwright Test contexts inherit the project `use.baseURL`, as `usage.e2e.ts` already relies on.
- [ ] **Step 6: Run** `bun test tests/repo/e2e-port.test.ts`, `bun run typecheck` and `bun run lint`. Expected: PASS.
- [ ] **Step 7: Run** `bun run test:e2e`, then `LIVESPEC_E2E_PORT=4500 bun run test:e2e`. Expected: both green.
- [ ] **Step 8: Commit** `test(e2e): take the Playwright dev server port from LIVESPEC_E2E_PORT`.

---

## Task 3: Document the ports and verify in parallel — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2

**Files:**
- Modify: `AGENTS.md`, `tests/repo/agents-md.test.ts`

- [ ] **Step 1: Write the failing test** `test("documents the test server ports")`. It checks that `agents` contains `LIVESPEC_E2E_PORT` and the phrase `free port`.
- [ ] **Step 2: Run** `bun test tests/repo/agents-md.test.ts`. Expected: FAIL.
- [ ] **Step 3: Update `AGENTS.md`.**
  - On the `bun run test:e2e` command line, say that it serves on `127.0.0.1:4399` and that `LIVESPEC_E2E_PORT=<port>` runs it beside another worktree.
  - On the `test:journeys` line, say that journeys start their own dev server on a free port, with the cache keyed by the pinned identity, so parallel worktrees need no setup.
  - Keep each item to one or two lines.
- [ ] **Step 4: Run** `bun run check`. Expected: PASS.
- [ ] **Step 5: Run the parallel check.** Create a second worktree from this branch with `wt switch -c tmp/ports-peer --base change/journeys-parallel-ports --no-cd`, then run `bun install --frozen-lockfile` in it. Start the two sides at the same time:
  - this worktree: `bun run test:e2e && bun run test:journeys:replay`
  - the peer: `LIVESPEC_E2E_PORT=4500 bun run test:e2e && bun run test:journeys:replay`

  Expected: both green. To prove the runs overlapped, record in `apply.md` the commands, exit codes, start and end timestamps, and the journey ports from each `.e2e/logs/app.log`. Remove the peer with `wt remove tmp/ports-peer`.
- [ ] **Step 6: Commit** `docs(agents): document the test server ports`.

---

## Scenario → test

- user-journeys / Cache committed, output ignored → existing `tests/repo/gitignore.test.ts` (unchanged)
- user-journeys / Pinned dependencies → existing `tests/repo/journeys.test.ts` "e2e Army dependencies are exact-pinned…" and "playwright is not added…"
- user-journeys / Identity keeps the recorded cache key → `tests/repo/journeys.test.ts` "journeys ask for a free port…" and "the pinned identity keys every committed cache entry"
- user-journeys / Two worktrees replay at the same time → Task 3 Step 5, manual parallel run recorded in `apply.md`
- repo-scaffold / Default port → `tests/repo/e2e-port.test.ts` (unset, blank)
- repo-scaffold / Port override → `tests/repo/e2e-port.test.ts` (`4500`, `" 4500 "`)
- repo-scaffold / Invalid port → `tests/repo/e2e-port.test.ts` (`abc`, `45.5`, `4500x`, `0`, `70000`)
- repo-scaffold / No hardcoded origin in Playwright tests → `tests/repo/e2e-port.test.ts` "Playwright tests do not hardcode the app origin"
- repo-scaffold / Two worktrees run Playwright at the same time → Task 2 Step 7 plus Task 3 Step 5 (manual, recorded)
- repo-scaffold / AGENTS.md names the port variable → `tests/repo/agents-md.test.ts` "documents the test server ports"
