# e2e Army only: implementation plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`browser-tests`, `user-journeys`, `ci-pipeline`, `repo-scaffold`, `test-determinism`) and `design.md`.

**Goal:** all browser tests run with e2e Army, Playwright is gone, and no test run leaves anything in the system temp folder (#326).

**Architecture:** one `e2e.config.ts` with the targets `journeys` and `technical`, each with its own app service, run directory and report. Checks move file by file to `tests/e2e/*.check.ts` while Playwright still runs. A repository guard reconciles native calls with a reviewed list.

**Tech Stack:** Bun 1.5, go-task 3.55, `e2e` 0.27.0-beta.0, `@e2e-dev/web` 0.18.0-beta.0, Chrome headless shell 159.0.8154.59.

## Global Constraints

- Exact pins. No dependency is added beyond the two upgrades; ask the owner first.
- `agent.act` for every user action. A native action needs an entry; `not-replayable` only after a recording attempt ended in `no-change`.
- Never `agent.assert`, `agent.waitFor` or `agent.extract`. After every `act`, at least one locator or `expect(screen)` matcher, or the recording is not saved.
- Each moved check keeps every assertion of the old one. If the beta cannot support a check, stop and ask the owner. Never weaken, skip or drop it.
- A failing check that shows a product bug: report it for its own issue. Do not change `apps/` or `packages/` source.
- Beta string queries match the whole text and case; Playwright matched a case-insensitive part. An old string without `exact: true` becomes `{ exact: false }` or a RegExp.
- A negative assertion (`toHaveCount(0)`, `toBeHidden`, `.not…`) must not pass on a query that never matches. Show in the same test, or by a temporary change, that its locator matches when the thing is there, and note how in `migration.md`.
- No retries, sleeps or raised timeouts as a fix. No lint suppression without the owner.
- Do not edit the bundled agent skills or `openspec/changes/archive/`.
- Record with `E2E_MODEL_*` from the shell. Before each commit, check that new files in `.e2e/cache/` hold no secret.
- `CHROME_HEADLESS_SHELL_PATH` must point to the pinned binary. On this machine: `~/.cache/chrome-for-testing/159.0.8154.59/chrome-headless-shell-mac-arm64/chrome-headless-shell`.
- The API reference is `node_modules/e2e/docs/`; start with `migrate/playwright.mdx`.

## Review Focus

- A moved negative assertion passes because its query can no longer match anything → positive control. "How to move a check", step 6.
- The shell exports `LIVESPEC_DATA_DIR`, `TMPDIR` or `CI=0` → the run ignores all three. Task 1, step 1.
- A run is killed after it materialised read-only skills → the next run starts empty. Task 1, step 1.
- A tracker started after a plain `navigate` counts the page's own requests → the guard refuses it. Task 2, step 5.
- A step replays but its test counts other requests than when recorded → every count check runs in both modes. "How to move a check", steps 4 and 5.
- A worktree path with a space → the paths in the Taskfile are quoted. Task 1, step 1.

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `Group` (`e2e/app.ts`) | new | `type Group = "journeys" \| "technical"` | no |
| `appIdentity` (`e2e/app.ts`) | new, replaces `journeyApp` | `{ identity: "http://127.0.0.1:4410/", environment: "test" } as const` | no |
| `appOptions` (`e2e/app.ts`) | new | `(group: Group) =>` the options of `server()`: `executable: "bun"`; `args: ({ port }) => ["run","--cwd","apps/web","dev","--host","127.0.0.1","--port",String(port),"--strictPort","--bypass-lock"]` (`--bypass-lock` because Vite's lock is per project and would refuse the second group's server; each run has its own port and data directory); `env: { LIVESPEC_DATA_DIR: <repo root>/.e2e/run/<group>/data, LIVESPEC_DEV_FIXTURE: "1", LIVESPEC_NOTIFICATIONS_DESKTOP: "0" }`; `log: ".e2e/run/<group>/app.log"`; `autoStart: false` | no |
| `openPage` (`e2e/pending.ts`) | new | `(screen: WebScreen, path: string) => Promise<void>`: `navigate`, then `whenLoaded`; the page helper of both groups | no |
| `e2e.config.ts` | modified | `services: { journeysApp, technicalApp }`; targets `journeys` (`tests/journeys/**/*.journey.ts`) and `technical` (`tests/e2e/**/*.check.ts`), each `{ ...appIdentity, engine: web({ browser: chromeHeadless(…), app: { service } }) }`. Agents, `retries: 0`, `workers: 1` and cache modes unchanged | no |
| `e2e:run-dir`, `e2e:run` (Taskfile) | new, internal | `e2e:run-dir` needs `GROUP`; `e2e:run` needs `GROUP`, takes `STRICT` and `ARGS` | no |
| `e2e:technical:replay`, `e2e:technical:record` | new | Same behaviour as the journey tasks, after `build:web` | yes (contributors) |
| `build:web` (Taskfile) | modified | Runs the build with `TMPDIR=<repo root>/.task/tmp`. Added because Node's compile cache of a Vite build landed in the system temp folder, which "No leftovers in the system temp folder" forbids for a technical run | no |
| `e2e:playwright`, `e2e:data`, `LIVESPEC_E2E_PORT` | removed | — | yes (contributors) |
| `nativeCalls` (`tests/repo/native-actions.ts`) | new | `(file: string, source: string) => number[]` (1-based lines) | no |
| `parseNativeActions`, `judgedAgentCalls` (`tests/repo/native-actions.ts`) | new | `(raw: unknown) => NativeAction[]`, throws naming each bad entry; `(file, source) => number[]`. Added so the schema and the model-judged calls are testable scans | no |
| `hardcodedOrigins` (`tests/repo/determinism-scan.ts`), `placeholderTexts` (`tests/repo/journeys-check.ts`) | new | `(file, source) => number[]`; `(component: string) => string[]`, which keeps `PENDING` (exported by `e2e/pending.ts`) in step with the app's placeholders | no |
| `tests/repo/native-actions.json` | new | `{ file: string; line: string; count: number; test: string; kind: "not-replayable" \| "not-expressible" \| "not-an-action"; reason: string }[]` | no |
| `migration.md` (this change's folder) | new | Table: old file, old title, new file and title or covering journey, assertions compared | no |

---

## Task 1: Runner upgrade and journeys — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Modify: `package.json`, `bun.lock`, `e2e.config.ts`, `e2e/app.ts`, `Taskfile.yml`, `.github/workflows/e2e.yml`, `tests/journeys/**/*.ts`, `tests/repo/journeys.test.ts`, `tests/repo/scripts.test.ts`, `tests/repo/ci.test.ts`, `tests/repo/gitignore.test.ts`, `.e2e/cache/*`

**Interfaces:** produces `Group`, `appIdentity`, `appOptions`, `e2e:run-dir` and `e2e:run`.

- [ ] **Step 1: Write the failing repository tests**
  - `journeys.test.ts`: `PINNED` holds the two beta versions. `appOptions("journeys")` has no `port` and no `reuseExisting`; `args({ port: 5123 })` ends with `"--port", "5123", "--strictPort", "--bypass-lock"`; `env.LIVESPEC_DATA_DIR` ends with `.e2e/run/journeys/data`. The identity digest test reads `appIdentity`.
  - Port the two `e2e:data` tests to `e2e:run-dir`: `data/` and `tmp/` exist and are empty, also after a `0555` folder with a `0444` file, and in a root folder whose name has a space.
  - `e2e:run` test: put a stub `bunx` first on `PATH` that prints `TMPDIR`, `CI` and its arguments; run `task e2e:journeys:replay` with `TMPDIR=/elsewhere CI=0`. Run it in a temporary root that holds a copy of `Taskfile.yml` and stub `node_modules/.bin` files, never in the repository: `e2e:run-dir` deletes the data of a run in progress. Expect `TMPDIR` to be `<root>/.e2e/run/journeys/tmp`, `CI` to be `1`, and the arguments to hold `--target journeys` and `--output .e2e/journeys`.
  - `scripts.test.ts`: `CONTRACT` replaces `e2e:data` with `e2e:run-dir` and `e2e:run`.
  - `gitignore.test.ts`: `.e2e/journeys/report.json`, `.e2e/technical/report.json` and `.e2e/run/journeys/data/x` are ignored.
  - `ci.test.ts`: the `journeys` upload path contains `.e2e/journeys/`, with `include-hidden-files: true`; without it the action skips dot folders and uploads nothing.
- [ ] **Step 2: Run them.** `bun test tests/repo/journeys.test.ts tests/repo/scripts.test.ts tests/repo/gitignore.test.ts tests/repo/ci.test.ts` → the new cases fail.
- [ ] **Step 3: Upgrade.** `bun add -d -E e2e@0.27.0-beta.0 @e2e-dev/web@0.18.0-beta.0`. Write `e2e/app.ts` and `e2e.config.ts` per Contracts, with the `journeys` target only.
- [ ] **Step 4: Write the tasks.** `TMPDIR` and `CI` are command prefixes, not `env:` (design D3):

```yaml
  e2e:run-dir:
    internal: true
    requires: { vars: [GROUP] }
    cmds:
      # Materialised skills are read-only on purpose, so a previous run leaves dirs rm cannot empty.
      - if [ -d ".e2e/run/{{.GROUP}}" ]; then chmod -R u+w ".e2e/run/{{.GROUP}}"; fi
      - rm -rf ".e2e/run/{{.GROUP}}" && mkdir -p ".e2e/run/{{.GROUP}}/data" ".e2e/run/{{.GROUP}}/tmp"

  e2e:run:
    internal: true
    deps: [deps:node]
    requires: { vars: [GROUP] }
    cmds:
      - task: e2e:run-dir
        vars: { GROUP: "{{.GROUP}}" }
      - '{{if .STRICT}}CI=1 {{end}}TMPDIR="{{.ROOT_DIR}}/.e2e/run/{{.GROUP}}/tmp" bunx --no-install e2e run --target {{.GROUP}} --output .e2e/{{.GROUP}} {{.ARGS}}'
```

  `e2e:journeys:replay` calls `e2e:run` with `STRICT: "1"` and `ARGS: "{{.CLI_ARGS}}"`; `e2e:journeys:record` with `STRICT: ""` and the same `ARGS`. Always pass both: go-task fills an unset variable from the shell. Delete `e2e:data`.
- [ ] **Step 5: Move the journeys to the new API.** `app.open(path)` → `openPage(screen, path)` (212 calls; changed during Task 1: `navigate` resolves before hydration, see design D6); `expect(browser)` → `expect(screen)` (27); `browser.url()` → `screen.url()`; `browser.addInitScript` → `context.addInitScript`; `browser.evaluate` and `browser.locator` → the same on `screen`. The seed helpers take a `WebScreen` instead of a `Browser`. Titles, goals and assertions stay the same.
- [ ] **Step 6: Type check and run the repository tests.** `task lint:types` and step 2's command → pass.
- [ ] **Step 7: Try one journey first.** `task e2e:journeys:record -- tests/journeys/dialogs.journey.ts` → 4 passed. If the beta cannot drive livespec, stop and report to the owner.
- [ ] **Step 8: Record all.** `git rm -q .e2e/cache/*.json`, then `task e2e:journeys:record` → 26 files pass and the summary has no "not saved".
- [ ] **Step 9: Replay.** `env -u E2E_MODEL_BASE_URL -u E2E_MODEL_ID -u E2E_MODEL_API_KEY task e2e:journeys:replay` → all pass, 0 model calls. Move one cache file away and replay its journey → `REPLAY_MISSING`; restore the file.
- [ ] **Step 10: Commit.** `test(e2e): upgrade e2e Army to 0.27.0-beta.0 and re-record the journeys`

---

## Task 2: Technical target, helpers and guard — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `tests/repo/native-actions.ts`, `tests/repo/native-actions.test.ts`, `tests/repo/native-actions.json`, `tests/e2e/theme.check.ts`, `openspec/changes/e2e-army-only/migration.md`
- Create in `tests/e2e/support/`: `remote-bridge.ts`, `reset-fixture.ts`, `navigate-in-app.ts`, `dialogs-seed.ts`, `projects-seed.ts`, `connections-seed.ts`, `specs-seed.ts`, `usage-seed.ts`, `settings-seed.ts`, `board-seed.ts`, `notifications-seed.ts`, `chat-seed.ts`, `tracking.ts`, `loaded-screen.ts`, `chat-dialog.ts`, `notification-recorder.ts`, `quiet-window.ts`
- Modify: `e2e.config.ts`, `Taskfile.yml`, `tests/repo/determinism-scan.ts`, `tests/repo/test-determinism.test.ts`, `tests/repo/timer-allow-list.ts`, `tests/repo/scripts.test.ts`, `tests/repo/journeys.test.ts`, `tests/repo/journeys-check.ts`, `.e2e/cache/*`

**Interfaces** (produces, all in `tests/e2e/support/`; types from `@e2e-dev/web`):
- The exported functions of the old `fixture.ts` keep their names, arguments and results, taking `WebScreen` instead of `Page`. One file for all of them would hold every feature's seeding (over 600 lines), so each module has one responsibility, without a barrel; checks import from the module that owns the name:
  - `remote-bridge.ts`: `invokeRemote`, `callRemote`, `failureOf`, `statusOf`, `seed`, `ensureApp`, `whenHydrated`, `whenShortcutScope`, `REMOTE` and `RemoteArg` (any JSON value, so the bridge imports no feature).
  - `reset-fixture.ts`: `resetFixture`. `navigate-in-app.ts`: `navigateInApp`.
  - `<feature>-seed.ts` for `dialogs`, `projects`, `connections`, `specs`, `usage`, `settings`, `board`, `notifications` and `chat`: what seeds and probes that feature (`setAttention` is in `notifications`, `saveDraft` and `liveSubscribers` are in `dialogs`, `fixtureCounters` is in `connections`).
- `tracking.ts`: `trackRemote(context: WebContext): Promise<RequestTracker>` (requests to `/_app/remote/`, no bodies), `finishedBodies(screen, tracker): Promise<{ bodies: string[]; skipped: string[]; pending: string[]; failed: string[] }>` (see design D6; `skipped` holds the URLs of the streams left out as open, `pending` and `failed` those of the requests without a response, and a tracker that dropped requests throws), `remoteNames(t: RequestTracker): string[]`, `remoteName(url: string): string | undefined`, `untilQuiet<T>(sample: () => T | Promise<T>, window?: { samples?: number; intervalMs?: number }): Promise<T>` (resolves with the value once it stayed equal as JSON), and `measureRequests(launch, setup: WebScreen, opts): Promise<{ requests: number; serviceCalls: number }>`, which opens and disposes its own session under a new name on every call, since the runner refuses a used name even after `dispose()`. It also exports `keepResourceTimings(context): Promise<void>`, the init script of design D6: `finishedBodies` needs it before the page opens, which it cannot do itself, and throws without it when the tracker holds event streams.
- `loaded-screen.ts`: `openLoaded(context, screen, path, due: readonly string[]): Promise<{ remoteRequestsOf(act, shown): Promise<string[]> }>`.
- `chat-dialog.ts`: `chatDialog`, `chatMessages`, `openChat`, `chipMarkup`, `settled`, `openLoadedChat`, `openQuietChat`, and `holdRoute(context, name): Promise<{ reached: Promise<void>; release(): void }>`. `sendText` is not ported; sending is an `agent.act`.
- `notification-recorder.ts`: `stubNotification(context, permission)`.
- `quiet-window.ts`: `quietFor(ms: number, reason: string): Promise<void>`, a `test.step` around one timer.

- [ ] **Step 1: Write the failing guard tests** in `native-actions.test.ts`:

```ts
expect(nativeCalls("a.check.ts", `await screen.getByRole("button", "Save").tap();`)).toEqual([1]);
expect(nativeCalls("a.check.ts", `await row\n  .getByRole("button")\n  .click();`)).toEqual([3]);
expect(nativeCalls("a.check.ts", `await screen.keyboard.press("Escape");`)).toEqual([1]);
expect(nativeCalls("a.check.ts", `await screen.back();`)).toEqual([1]);
expect(nativeCalls("a.check.ts", `await screen.evaluate(() => 1);`)).toEqual([1]);
expect(nativeCalls("a.check.ts", `await agent.act("Click Save");`)).toEqual([]);
expect(nativeCalls("a.check.ts", `await screen.navigate("/"); await screen.reload();`)).toEqual([]);
expect(nativeCalls("a.check.ts", `// await x.tap();\nconst s = ".fill(";`)).toEqual([]);
```

  `tracker.clear()` and `context.storage.clear()` are not counted.

  Also: the list parses against its schema (non-empty `reason` and `test`, known `kind`), and `reconcile` over `tests/e2e/**/*.ts` minus the old Playwright files (excluded until Task 8) and `tests/journeys/**/*.ts` has no unlisted and no stale entry. A file under `tests/e2e/` with `agent.assert`, `agent.waitFor` or `agent.extract` is reported.
- [ ] **Step 2: Run** `bun test tests/repo/native-actions.test.ts` → fails, module missing.
- [ ] **Step 3: Implement `nativeCalls`** on `codeOnly` and `lineAt` from `source-tokens`. Counted names: `tap click dblclick doubleTap secondaryTap longPress fill clear press pressSequentially check uncheck selectOption focus blur hover dragTo setInputFiles swipe scrollTo scrollIntoView scrollUntilVisible tapAt doubleTapAt back forward evaluate`, plus any call on `keyboard` or `mouse`. List the journeys' two existing native calls (`support/seed.ts` as `not-an-action`; the 20,001-character insert in `chat-compose.journey.ts` as `not-expressible`, since a recording holds at most 4,096 typed characters). Run step 2 → pass.
- [ ] **Step 4: Add the target and tasks.** The `technical` target and service; `e2e:technical:replay` and `e2e:technical:record` with `deps: [deps:node, build:web]`, both through `e2e:run`. `scripts.test.ts` lists both names first and fails, then passes. Test in `journeys.test.ts`: each target uses its own service and both services have `autoStart: false`.
- [ ] **Step 5: Move the determinism guards.**
  - `lateRequestListeners` also flags `trackRequests(` or `trackRemote(` after a plain `.navigate(` in the same test, unless `openLoaded(` came in between. Tests: flagged after `navigate`; accepted before `navigate`; accepted after `openLoaded`. Rule R9 loads `tests/e2e/**/*.check.ts` as well as `*.e2e.ts` from now on. `repoFiles` throws on a pattern without files, so add this pattern together with the first check in step 7. The native action guard reads `tests/e2e/**/*.ts` minus the old Playwright files.
  - `QUIET_HELPER` accepts `quiet-window.ts` too; give its timer an entry in `TIMER_ALLOWED`.
  - New scan `hardcodedOrigins(file, source)`: `/127\.0\.0\.1:\d+/` in `tests/e2e/**` or `tests/journeys/**` is reported; `127.0.0.1:${port}` is not. While Playwright exists it skips `support/port.ts`.
- [ ] **Step 6: Write the helpers** per Interfaces. `task lint:types` → pass.
- [ ] **Step 7: Move `theme`** as `theme.check.ts`: one session per colour scheme through `launch` and `emulateMedia`, same three colour assertions, `navigate` with `waitUntil: "load"` so the styles apply before they are read. Its `evaluate` gets a `not-an-action` entry. Start `migration.md` with its two rows. `task e2e:technical:replay` → 2 passed.
- [ ] **Step 8: Prove the run directory.** With `T=$(mktemp -d)`, run `TMPDIR=$T task e2e:technical:replay` (a) as is, (b) with a temporary failing assertion, (c) killed with `kill -9` on the `e2e run` process group while a test runs. `ls -A $T` is empty after each, and the run after (c) passes. Chrome is started detached, so after (c) also look for a leftover Chrome or dev server process, stop it, and report it to the owner if it stays behind. If `build:web` or `task` itself writes to `$T`, set `TMPDIR` for that step too. Then `TMPDIR=$T bunx --no-install e2e list`, and a replay without `CHROME_HEADLESS_SHELL_PATH` → no data directory in `$T`.
- [ ] **Step 9: Run both groups at once.** After `touch apps/web/src/app.html`, start both replay tasks in one worktree → both pass. On a clash over `.svelte-kit`, follow the design's risk entry.
- [ ] **Step 10: Commit** after `bun test tests/repo` and `task lint` pass. `test(e2e): add the technical target, helpers and native action guard`

---

## How to move a check (Tasks 3 to 7)

1. Read the old test. Write the new one in `tests/e2e/<same name>.check.ts` with the same title and every assertion, using the design D6 mapping.
2. Write each user action as one `agent.act` goal in words visible on the screen, values through `params`, followed by an `expect`.
3. Record: `task e2e:technical:record -- tests/e2e/<name>.check.ts`. On failure, read `.e2e/technical/results/<test>/trace.md` and correct the goal first.
4. A step reported as `no-change` gets a native action and a `not-replayable` entry. A step from the task's "Expected native" list still gets a recording attempt when a goal can express it.
5. Replay without a model: `task e2e:technical:replay` → pass, 0 model calls, request counts as recorded.
6. Break one key assertion or its precondition for a moment and see the test fail. Give every negative assertion its positive control.
7. Add a row per old test to `migration.md`. Keep the old file until Task 8.
8. Run `bun test tests/repo` and `task lint`, then commit.

Tasks 3 to 7 all write `migration.md`, `tests/repo/native-actions.json` and `.e2e/cache/`, so they run one after another.

## Task 3: Dialogs, drafts, deep links, shell, live — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:** Create `tests/e2e/{dialogs,drafts,deep-links,shell,live}.check.ts`. Modify the three shared files above.

**Expected native:** the refused click on the inert dialog, which the agent cannot see; scrolling the dialog to offset 400 ("closing the top restores the one below"); reading `history.length`; the in-app navigation helper (its entry names each caller); the shortcut press in "top dialog scope only" only if the agent's press does not reach the page.

- [ ] **Step 1: Compare before deleting.** In `migration.md`, list the assertions of each old test beside those of its candidate journey. Known differences that keep a check: "related item stacks on top" (`opacity-90`), "lower dialogs are inert" (a click on the lower Submit is refused), "closing a deep-linked stack" (the exact `d` stack after Escape), "draft survives a reload" (a real reload without closing), "reloading a deep link" (a real reload), "unknown project" (status 404). Moving a missing assertion into the journey is allowed when the journey's scenario states it.
- [ ] **Step 2: Move `dialogs`, `drafts`, `deep-links`, `shell`** by the steps above. "draft survives closing" keeps its point: no wait for the debounced save before closing. Check that the agent does not wait past the debounce; if it does, the close is `not-expressible`.
- [ ] **Step 3: Move `live`.** "eight stacked dialogs" counts open streams as in design D6. "server rendering a deep link" uses the `request` fixture.
- [ ] **Step 4: Commit.** `test(e2e): move dialog, draft, deep link, shell and live checks`

## Task 4: Board, specs, usage, request counts — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:** Create `tests/e2e/{board-actions,board-live,board-request-count,request-count,specs-live,specs-request-count,specs-states,usage,usage-request-count}.check.ts`. Modify the three shared files.

**Expected native:** none, apart from reads. In "Signal during a refused start", the start click happens while the response is held; the agent must finish before the signal is set.

- [ ] **Step 1: Move the board files and `request-count`.** "Time advances without a request" installs the clock in its own session.
- [ ] **Step 2: Move the specs and usage files.** "Stale retention form" uses two sessions through `launch`.
- [ ] **Step 3: Commit.** `test(e2e): move board, specs, usage and request count checks`

## Task 5: Chat and reference chips — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Very Hard
**Blocked by:** Task 2

**Files:** Create `tests/e2e/{chat-live,chat-picker,chat-remote,chat-request-count,reference-chips}.check.ts`. Modify the three shared files.

**Expected native:** the swallowed scroll event in "Message arrives right after the user scrolls up"; the exact scroll to the top in "New messages control"; moving the pointer to 0,0 to end a hover; focusing the composer without a visible change.

- [ ] **Step 1: Move the chat files.** In "Event during a send" and "Redirect refreshes", the response is held while the agent acts. If the agent waits for the held response and times out, record that and list the click as `not-expressible`.
- [ ] **Step 2: Move `reference-chips`.** Hover and Tab steps show a tooltip, so the agent records them. The `resolveRef`, `resolveForgeItem`, `resolveMany` and `forgeLists` counts stay exactly as in the old file.
- [ ] **Step 3: Commit.** `test(e2e): move chat and reference chip checks`

## Task 6: Connections, projects, notifications — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:** Create `tests/e2e/{connections,projects,notifications}.check.ts`. Modify the three shared files.

**Expected native:** calling `onclick` of the stubbed notification, which is not on the page; the window marker that proves the other tab did not reload (`not-an-action`).

- [ ] **Step 1: Move `connections` and `projects`.** The two token checks track responses with bodies, read every finished response through `finishedBodies`, finished streams included, as the old checks did. They still expect more than 3 bodies. A stream that is still open is left out, also as before; each check asserts the exact `skipped`, `pending` and `failed` sets, so a body cannot be left out unnoticed.
- [ ] **Step 2: Move `notifications`.** The recorder is installed before the first `navigate`. "No permission, no feed" stays a loop over `denied` and `default`.
- [ ] **Step 3: Commit.** `test(e2e): move connection, project and notification checks`

## Task 7: Settings and binary — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:** Create `tests/e2e/{settings,settings-request-count,binary}.check.ts`. Modify the three shared files.

**Expected native:** removing the `disabled` attribute in "Server refuses a held project".

- [ ] **Step 1: Move the settings files.** "The DSN never reaches the browser" keeps all four body assertions and takes documents by `resourceType === "document"`. "Disabled delete button is described" reads the element named by `aria-describedby` and expects the same text.
- [ ] **Step 2: Move `binary`.** It keeps `mkdtemp(tmpdir())`, which now lies in the run directory, and stops the process in `finally`. The refused seed call uses the `request` fixture and still expects 404.
- [ ] **Step 3: Commit.** `test(e2e): move settings and binary checks`

---

## Task 8: Remove Playwright — implements 8

**Covers:** 8.1, 8.2, 8.3, 8.4, 8.5
**Difficulty:** Normal
**Blocked by:** Task 3, Task 4, Task 5, Task 6, Task 7

**Files:**
- Delete: `playwright.config.ts`, `tests/e2e/*.e2e.ts`, `tests/e2e/support/{port,fixture,chat,loaded-page,notification-stub,quiet,request-count}.ts`, `tests/repo/e2e-port.test.ts`
- Modify: `package.json`, `bun.lock`, `Taskfile.yml`, `tsconfig.json`, `.oxlintrc.json`, `.gitignore`, `.github/workflows/e2e.yml`, `AGENTS.md`, `docs/design/workbench/30-platform.md`, `docs/design/workbench/04-change-briefs.md`, `scripts/design/briefs.ts`, `tests/repo/{journeys,ci,scripts,lint-rules,agents-md,test-determinism,native-actions}.test.ts`, `tests/repo/determinism-scan.ts`

- [ ] **Step 1: Check the table.** `migration.md` has 172 rows, one per `test(` declaration in `tests/e2e/*.e2e.ts`, and each names a test that passes in replay. If not, stop.
- [ ] **Step 2: Write the failing tests.**
  - `journeys.test.ts`: no manifest declares `playwright` or `@playwright/test`; `playwright.config.ts` does not exist; no import of `@playwright/test` in the folders the spec names.
  - `scripts.test.ts`: `CONTRACT` drops `e2e:playwright`; `e2e` runs `e2e:technical:replay`, then `e2e:journeys:replay`; the sources and lint patterns drop `playwright.config.ts`.
  - `ci.test.ts`: the jobs are `technical` and `journeys`; both upload `.e2e/<group>/` on `failure()` with hidden files included; `e2e-ok` needs both.
  - `agents-md.test.ts`: as in the scenario "AGENTS.md describes one runner".
- [ ] **Step 3: Run** `bun test tests/repo` → the new cases fail.
- [ ] **Step 4: Delete and update.** `bun remove @playwright/test`. `deps:node` tests `node_modules/.bin/e2e`. Remove `test-results/` and `playwright-report/` from `.gitignore`. `WEB_BUILDING_TASK` names `e2e:technical:replay` and `e2e:technical:record`. Drop the Playwright branches of `lateRequestListeners` and `QUIET_HELPER`. The `tests/e2e/**/*.e2e.ts` patterns become `*.check.ts`. The native action guard already covers `tests/e2e/**/*.ts`; remove `guardedFiles` (its exclusion of the old Playwright files) and its tests from `native-actions.ts` and `native-actions.test.ts`.
- [ ] **Step 5: Update the docs.** Edit `scripts/design/briefs.ts`, then generate `04-change-briefs.md` with `bun scripts/design/update-bodies.ts . ttdua/livespec <state.json>`. Never pass `--apply`: it edits GitHub issues. `<state.json>` is a scratch file `{ "issues": { "change:<id>": <number> } }` built from the issue numbers in the current briefs. The diff must hold only the Playwright wording. As executed: the generator cannot run (`briefs.ts` has no `user-journeys` brief, on `main` too), so `04-change-briefs.md` was edited by hand.
- [ ] **Step 6: Run** `bun install --frozen-lockfile && task lint && bun test tests/repo && task e2e` → pass. `rg -il playwright --glob '!openspec/**' --glob '!bun.lock' --glob '!packages/packs/bundled/**'` → only repository tests that check its absence.
- [ ] **Step 7: Commit.** `test(e2e)!: remove Playwright (#326)`

## Task 9: Whole-change verification — implements 9

**Covers:** 9.1, 9.2, 9.3
**Difficulty:** Normal
**Blocked by:** Task 8

**Files:** Modify only what a failure requires. Create no product code.

- [ ] **Step 1:** `git clean -xdn .e2e`, review the list, delete those ignored files, then `task check` and `task e2e` without `E2E_MODEL_*` → pass, 0 model calls. Note both groups' durations for the 20-minute CI limit.
- [ ] **Step 2:** Run both full replays at the same time in this worktree → both pass. Repeat Task 2, step 8 with the full technical suite, and once with the real system temp folder: `ls $TMPDIR | grep -E '^(livespec-|e2e-chrome-)'` is the same before and after.
- [ ] **Step 3:** Run `task e2e:technical:replay` in this worktree and in a second one, created with `wt`, at the same time → both pass. Remove the second one with `wt remove`.
- [ ] **Step 4:** Draft the follow-up issue "Move e2e Army to stable 0.27.0" (scope: versions, recordings if the key changes, docs) and show it to the owner. Do not create it without approval.

---

## Scenario → test

**browser-tests**
- Playwright is gone → `journeys.test.ts` (Task 8)
- Replay without a model → Task 9, step 1; CI job `technical`
- Model-judged result is refused → `native-actions.test.ts`
- Unlisted native action is refused; Browser back is counted; Agent action needs no entry; Every evaluate is counted; Opening a page needs no entry → `native-actions.test.ts`
- Convenience is not a reason → review of `native-actions.json` in each task
- Stale entry is refused; Entry without a reason is refused → `native-actions.test.ts`
- Each run starts empty; Exported data directory is ignored → `journeys.test.ts` (Task 1)
- Interrupted run leaves the temp folder clean; Listing and a missing browser create nothing → Task 2, step 8 and Task 9, step 2
- Both groups at the same time → Task 2, step 9 and Task 9, step 2
- Hardcoded origin is refused → `test-determinism.test.ts`
- Technical checks in two worktrees → Task 9, step 3
- AGENTS.md describes one runner → `agents-md.test.ts`

**user-journeys**
- Journey names a living scenario; Journey of an active change; the six seeding scenarios → existing `journeys.test.ts` and `journeys-check.ts`
- Actions through the agent, results through expect → `native-actions.test.ts`, `journeys.test.ts`, review
- Cache committed, output ignored → `gitignore.test.ts`
- Pinned dependencies; Identity keeps the recorded cache key; Only the selected target's server starts → `journeys.test.ts`
- Two worktrees replay at the same time → Task 9, step 3, run with the journeys task too
- Missing cache entry in replay; Replay without a model → Task 1, step 9
- CI job shape → `ci.test.ts`
- CI job passes without a secret → first `e2e.yml` run after merge

**ci-pipeline**
- Leaves are callable on their own → `scripts.test.ts`
- Merge to main runs e2e; E2E workflow shape → `ci.test.ts`

**repo-scaffold**
- The scenarios of Strict TypeScript → unchanged tests; `scripts.test.ts` and `lint-rules.test.ts` for the dropped file

**test-determinism**
- Navigation outside openPage is refused → `test-determinism.test.ts`
- Bare wait is refused; The helper may wait → `test-determinism.test.ts`
- The scenarios of Test determinism guards → unchanged tests in `test-determinism.test.ts`
