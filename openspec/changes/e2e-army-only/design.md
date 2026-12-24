## Context

`brainstorm.md` holds the agreed approach. A throwaway spike ran the beta against a small page with our own `e2e/chrome-headless.ts` provider and the pinned Chrome 159.0.8154.59 on macOS:

| Question | Result |
|---|---|
| Does our provider work now that the runner drives Chromium over CDP? | Yes, unchanged |
| `launch()`, `newScreen()`, `trackRequests`, `emulateMedia`, `clock` | Work; `launch()` isolates storage, `newScreen()` shares it |
| Navigating to an origin other than the app (binary checks) | Works |
| Record then strict replay of click, Escape, typing and hover | Replays with no model call |
| A click that changes nothing on screen | Reported as "not saved"; strict replay fails with `REPLAY_MISSING` |
| `appIdentity` digest for the identity we pin | Same as in the committed entries |
| `TMPDIR` pointing to a long path in a project | Chrome starts and runs |

The spike did not run livespec itself. That is the first task.

## Goals / Non-Goals

**Goals:** the structure that lets both groups run side by side, move file by file, and leave nothing in the temp folder.

**Non-Goals:** sharing helpers between journeys and technical checks (one exception: `e2e/pending.ts` holds `PENDING` and the wait for a loaded page for both groups, so that the single repository test which keeps `PENDING` in step with the app covers both); raising the worker count (both groups share one server's fixture state); speeding up CI.

## Decisions

### D1. One config, two targets, two app services
`e2e.config.ts` declares the targets `journeys` and `technical`, each with its own `tests` glob and its own `server()` service (`autoStart: false`). Tasks select one with `--target`.

- Each service sets `LIVESPEC_DATA_DIR` in its own `env`, which wins over an inherited value. A developer's exported variable can never point a test at real data.
- Both targets pin the identity `http://127.0.0.1:4410/` and the environment `test`.
- Each dev server gets `--bypass-lock`, because Vite's lock is per project and would refuse the second one; port and data directory are already separate. Limit: both servers share Vite's dependency cache (`node_modules/.vite`), so one that re-optimizes dependencies can disturb the other.
- *Two config files* were rejected: they duplicate the model, cache and browser settings.
- `e2e/chrome-headless.ts` starts every browser with `--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4`. Chrome takes `@media (hover: hover)` from the input devices of the machine, and a CI runner has no mouse, so hover styles would not apply there.

### D2. One run directory per group
`.e2e/run/<group>/` holds `data/`, `tmp/` and `app.log`. Reports go to `.e2e/<group>/` through `--output`. Recordings stay in `.e2e/cache/`, one file per step, so the groups never write the same file.

An internal task `e2e:run-dir` makes the directory writable, deletes it and creates it again. Skills are materialised read-only, so `rm` alone fails.

`TMPDIR` points to `tmp/`. That covers Chrome profiles, the copied binary and anything the app writes, also when a run is killed: the next run clears it.

*Cleaning up in a teardown* was rejected: a killed run skips it.

### D3. Set `TMPDIR` and `CI` inside the command
go-task's `env:` does not override a variable the shell already has. macOS always sets `TMPDIR`, so `env: { TMPDIR: … }` would do nothing. Both are written as prefixes of the command. The same applies to `CI`, where an exported `CI=0` would turn strict replay off.

### D4. New files are named `*.check.ts`
Playwright collects `tests/e2e/*.e2e.ts`. New checks are `tests/e2e/*.check.ts`, so both runners work during the move and neither imports the other's files. The name is final: a recording is keyed by its file path, so renaming later would invalidate it.

New helpers get new file names in `tests/e2e/support/` for the same reason. The old ones are deleted with Playwright.

### D5. A scan and a list enforce agent-first
`tests/repo/native-actions.ts` scans `tests/e2e/**/*.ts` and `tests/journeys/**/*.ts` for native actions and reconciles them with `tests/repo/native-actions.json`, using the existing `reconcile` helper (file plus trimmed line plus count).

- **Counted:** locator actions (`tap`, `click`, `fill`, `press`, `check`, `selectOption`, `hover`, `focus`, …), `keyboard.*`, `mouse.*`, `screen.back`, `screen.forward`, scrolling and tapping at a point, every `evaluate(`, and every call of `navigateInApp`, which clicks inside the page for its caller.
- **Not counted:** `navigate` and `reload` (opening a page), `route`, `trackRequests`, `clock`, `launch`, `newScreen`, `addInitScript`.
- **Why every `evaluate`:** a scan cannot tell a read from a change. Each one gets an entry whose `kind` says which it is, and a reviewer checks it. The entry also names the test, for the reader; matching uses file, line and count.

| `kind` | Meaning |
|---|---|
| `not-replayable` | The recording attempt ended in `no-change` |
| `not-expressible` | No user goal describes it: a moment inside a race, an exact offset, a swallowed event |
| `not-an-action` | A read, seeding or a fixture call through `evaluate` |

### D6. API mapping

| Playwright | e2e Army |
|---|---|
| `page.goto(path)` and its status | `screen.navigate(path)`; status through the `request` fixture |
| `page.on("request")` | `context.trackRequests(pattern, { captureBodies: false })` |
| `page.on("response")` and bodies | `context.trackRequests(pattern)`, with `finishedBodies` below |
| `browser.newContext()` | `launch({ name })`, then `dispose()` |
| `context.newPage()` | `context.newScreen()` |
| `locator.locator(css)` | `screen.locator(css, { within })` |
| `toHaveJSProperty("inert")` | `toHaveAttribute("inert")` |
| `toHaveAccessibleDescription` | The text of the element named by `aria-describedby` |
| `page.waitForTimeout` in `quietFor` | A timer in the same single helper |
| Journeys: `app.open(path)`, `expect(browser)` | `openPage(screen, path)`, `expect(screen)` |
| `route` with a function, `{ times }` | A RegExp or `{ method, url }`; `{ times: 1 }` instead of `unroute` |
| `route.fulfill({ response })` | `status`, `headers` without `content-encoding` and `content-length`, and `body` from `route.fetch()` |
| `locator.evaluate` | `screen.evaluate(fn, selector)` |
| `isNavigationRequest()` | `resourceType === "document"` |

**Opening a page in a journey.** `screen.navigate` resolves at `DOMContentLoaded`, earlier than `app.open` did. A step could then start before hydration: a click was lost, or text that appears on hydration was recorded as its effect and strict replay ended in `end-mismatch`. `openPage` (`e2e/pending.ts`), shared by journeys and technical checks, navigates, then `whenLoaded` (same file) waits for `<html data-hydrated>` and for every pending placeholder (`Loading…` and the like) to be gone, so a page load is not recorded as an effect of the step. `Loading older messages…` is excepted: the chat shows it while older pages exist. `test-determinism` refuses `navigate` elsewhere under `tests/journeys/`.

**String matching differs.** A beta string query matches the whole text and its case; Playwright matched a case-insensitive part. A moved positive assertion then fails loudly, but a negative one can pass without testing anything. So every moved negative assertion needs a positive control.

**No direct equivalent:** `requestfinished`, used by "eight stacked dialogs keep the app responsive" to count open streams. A tracked request becomes `responded` when its headers arrive, not when it ends. The page's own resource timing lists only finished requests, so open streams are the tracked requests without such an entry, compared per URL and count. The spike confirmed this. The page needs a larger timing buffer (`performance.setResourceTimingBufferSize`) set by an init script, because Chrome keeps 250 entries by default and the dev server loads more modules than that.

`finishedBodies` reads every response that is not an event stream straight from the tracker, documents and requests from before a reload included. Only event streams go through the timing test, because reading an open stream never returns and the runner fails a test that leaves the read behind. A finished stream of an earlier document or of another screen has no timing entry and so looks open. The helper therefore returns `{ bodies, skipped, pending, failed }`: the URL of each stream it treated as open, and of each request still pending or failed, which has no body. A check asserts those exact sets. It throws when the tracker has dropped requests (it keeps 2,000). If one URL has both a finished and an open stream, the helper throws instead of skipping one; then the owner decides.

### D7. Failure code of a missing recording
With strict cache the beta stops with `REPLAY_MISSING` (no recording) or `REPLAY_STALE` (no longer matches) before it reaches the model. The `CI_MODEL_CALL_FORBIDDEN` guard in `e2e/model.ts` stays as a second barrier.

## Risks / Trade-offs

- [The beta fails on livespec itself] → Task 1 runs all journeys first. If it cannot be solved in our code, stop and ask the owner.
- [An agent step makes a request count differ] → Counts start after `openLoaded`. The recorded and the replayed run must give the same count.
- [A race check needs an action while a response is held] → Try `agent.act` first; list it only when it proves impossible.
- [`trackRequests` started late counts the page's own requests] → The existing guard against late listeners is moved to the new API.
- [Many recordings slow CI] → The job limit is 20 minutes and Playwright took 7 to 9. If a job passes 15 minutes, report it to the owner; do not raise the limit silently.
- [The beta API changes before the stable release] → Exact pins. A follow-up issue moves to stable `0.27.0`.
- [`build:web` of the technical task and the journeys' dev server write `apps/web/.svelte-kit` at the same time] → Task 2 runs both groups together before any check is moved. If they collide, the build gets its own output folder.
- [A check is lost in the move] → `migration.md` has one row for each of the 172 declarations, checked against the old files before they are deleted.

## Migration Plan

1. Upgrade and record the journeys. 2. Add the technical target and the guard. 3. Move the checks in five groups while Playwright still works. 4. Remove Playwright. Everything ships in one pull request. Rollback is a revert, since no user data or released artifact changes.
