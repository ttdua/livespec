# Issue drafts (not created; the owner decides)

## 1. e2e-army-stable: Move e2e Army to stable 0.27.0
Scope: pin `e2e` 0.27.0 and `@e2e-dev/web` 0.18.0 once they are released as stable; re-record only if the cache key changes; update the versions in the `user-journeys` spec and the repository test.
Acceptance: both groups replay strictly without a model; `e2e-ok` is green on main.
Trigger: stable release of 0.27.0.

## 2. notifications-feed-baseline: A request opened while the browser feed starts is announced nowhere
`newlyWaitingStream` (newly-waiting-feed.ts) registers the feed before it reads its baseline. A request opened in between lands in the baseline, so the browser stays silent, and the desktop notifier stays silent because the feed counts as active. This contradicts "Every waiting request notifies". Found by reading the code; not reproduced.
Acceptance: a test that opens a request while the first `waiting.list` is held gets exactly one notification.

## 3. add-project-pools-link: "Settings → Pools" links to a route that does not exist
AddProjectForm.svelte links to `/settings/pools`; only `/settings` exists. The check "Empty orchestrator pool" asserts the same href, so both change together.
Acceptance: the link opens the pools area of the settings, or is removed until that area exists.

## 4. design-briefs-generator: scripts/design/update-bodies.ts cannot run
It stops with "no brief for: user-journeys", on main too. Add the missing brief and regenerate.
Acceptance: the script runs without `--apply` and leaves the committed document unchanged.

## 5. e2e-ok-strict: e2e-ok accepts results other than success
It fails only on `failure` and `cancelled`; `ci-ok` also refuses other results. The release preflight relies on `e2e-ok`.
Acceptance: `e2e-ok` fails unless every needed job succeeded, with a repository test.

## 6. determinism-r9-open-page: The late tracker guard does not know `openPage`
R9 accepts a tracker started after `openPage`, which does not wait for the page's own requests.
Acceptance: the guard reports it, and reported checks use `openLoaded`.

## 7. e2e-interrupted-processes: kill -9 leaves Chrome and the dev server running
After `kill -9` on a run, the detached Chrome and dev server stay alive; the next run does not stop them. No data stays in the system temp folder.
Acceptance: the next run stops leftovers of the same group and worktree by recorded pid.

## 8. unit-test-temp-dirs: Unit tests leave directories in the system temp folder
93,133 `livespec-*` directories were counted on one machine on 2026-12-24, 89,863 of them `livespec-store-*`, a prefix used by packages/store/tests/test-store.ts and packages/config/tests/file-store.test.ts. Same symptom as #326, other source.
Acceptance: `task test:unit` adds no `livespec-*` directory to the system temp folder.

## 9. browser-test-guard-limits: Known limits of the browser test guards
- Native action list: matches the first line of a call, so a changed `evaluate` body or a new caller of a local helper is not seen.
- Playwright import guard: does not see `require.resolve`, template literals or `playwright-core`.
- Token checks do not read streams that are still open. Trigger: a stream payload gains a field from an account or the forge.
- Both dev servers of one worktree share `node_modules/.vite`. Trigger: a flaky parallel run.
- The judged-call and hardcoded-origin scans do not cover `e2e/`, where the shared `openPage` lives.
Acceptance: each limit is closed, or accepted with a reason, when its trigger occurs.
