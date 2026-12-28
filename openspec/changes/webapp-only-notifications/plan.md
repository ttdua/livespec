# Web-app-only notifications Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** livespec asks for attention only inside its pages; no code or test can open a native dialog or a notification.

**Architecture:** The `notifications` feature keeps `WaitingRequests` → `AttentionSource` and the tab title. The desktop service, the browser channel and everything that served only them are deleted. A repository test keeps them out.

**Tech Stack:** Bun 1.5, SvelteKit 3, Svelte 5, valibot, e2e Army.

## Global Constraints

- Bun only; no new dependency; English in the repository.
- Production code has no comments except JSDoc.
- No lint exception, no timeout raise, no retry.
- Until Task 1 is done, run tests that compose the app with a stand-in `osascript` first on `PATH`, so no dialog opens. The stand-in lives in a temporary folder and is never committed.
- Do not edit a recording by hand. Do not change `03-change-breakdown.*`, `04-change-briefs.md` or `scripts/design/briefs.ts`.

## Review Focus

- A `config.toml` with `[notifications] desktop = "off"` (invalid today) must not stop the app → test in Task 2.
- `[notifications]` as a plain value, `notifications = 1`, must not stop the app either → test in Task 2.
- A settings write must keep a leftover `[notifications]` table in the file → test in Task 2.
- A request that starts waiting while the page is open must raise the count without a reload → check in Task 1.
- The seeded rows of the dev fixture and a real request with the same id must count once → kept test in Task 1.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `WaitingRequest` | modified | `Readonly<{ id: RequestId }>` | no |
| `NotificationAdapters` | modified | `{ decorateWaitingRequests?: (real: WaitingRequests) => WaitingRequests; decorateAttention?: (real: AttentionSource) => AttentionSource }` (changed during apply: the `waitingRequests` override goes too, because only the removed desktop service tests passed it) | no |
| `composeApp` deps | modified | without `runCommand` | no |
| `AppConfig` | modified | without `notifications` | yes |
| `Section`, `SECTIONS` | modified | without `"notifications"` | yes |
| `SettingField` | modified | without `"desktop"` | yes |
| `config.toml` `[notifications] desktop`, `LIVESPEC_NOTIFICATIONS_DESKTOP` | modified | removed; ignored when present | yes |
| `seedWaitingRequest` (dev fixture) | modified | `{ projectId: string; requestId: string }` | no |
| `newlyWaiting`, `leaveNewlyWaiting`, `feedActive` remote functions | modified | removed | no |
| `notificationCalls` | new | `(path: string, source: string) => string[]`, the names of the refused calls found in a source text; local to the guard test (changed in iteration 2: the path is needed, because comments are found by file type, W1 of verify.md) | no |

---

## Task 1: Channels outside the page — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `tests/repo/notification-guard.test.ts`
- Delete in `apps/web/src/lib/features/notifications/`: `server/{desktop-notifier,desktop-notifications,request-notifier,problem-notifier,system-problems,browser-feeds,newly-waiting-feed,feed-project-id,command-runner}.ts`, `domain/{escape,link,newly-waiting}.ts`, `hooks/{use-browser-notifications,use-notification-permission}.svelte.ts`, `components/NotificationsToggle.svelte`, `remote/notifications.remote.ts`, `schemas/feed.schema.ts`
- Modify in the same feature: `index.ts`, `domain.ts`, `server/ports.ts`, `server/attention.ts`
- Modify: `apps/web/src/lib/server/composition/{compose,wire-notifications,tokens,wire}.ts`, `apps/web/src/routes/projects/[project]/+layout.svelte`, `apps/web/src/lib/features/shell/components/ProjectHeader.svelte`
- Modify: `apps/web/src/lib/features/dev-fixture/{remote/fixture.remote.ts,schemas/seed.ts,server/fixture-waiting.ts,server/handles.ts}`
- Delete: `tests/web/notifications/{desktop-notifier,desktop-notifications,request-notifier,problem-notifier,system-problems,browser-feeds,newly-waiting-feed,newly-waiting,feed-project-id,escape,link}.test.ts`
- Modify: `tests/web/notifications/{support,attention.test}.ts`, `tests/web/composition/{notifications,compose}.test.ts`, `tests/web/dev-fixture/fixture-waiting.test.ts`
- Modify: `tests/e2e/support/notifications-seed.ts`, `tests/e2e/{notifications,request-count}.check.ts`, `tests/journeys/support/seed.ts`, `tests/journeys/notifications.journey.ts`, `tests/repo/native-actions.json`; delete `tests/e2e/support/notification-recorder.ts`

**Interfaces:**
- Consumes: `repoFiles` from `tests/repo/helpers.ts`, `scanSource` from `tests/repo/source-tokens.ts`.
- Produces: `WaitingRequest`, `NotificationAdapters` and `seedWaitingRequest` as in Contracts.

- [ ] **Step 1:** Write `tests/repo/notification-guard.test.ts` with a local `notificationCalls(source)` and three tests. It blanks only the comments that `scanSource` finds, so a glob string cannot hide code. Its patterns match `Notification` as a whole word, and the permission query as `name: "notifications"`:
  - `"Notification call is refused"`: each of `run("osascript", [])`, `spawn("notify-send")`, `new Notification("x")`, `Notification.requestPermission()`, `globalThis.Notification.permission`, `new window.Notification("x")`, `registration.showNotification("x")` and `navigator.permissions.query({ name: "notifications" })` gives a non-empty list, and so does `const g = "**/*.ts"; run("osascript");`.
  - `"Similar words are accepted"`: `// osascript` followed by `const a: NotificationAdapters = {}; client.onNotification("x"); "notifications" in config;` gives `[]`, and so does the Rust text `Incoming::Notification { method }`.
  - `"Repository holds no notification call"`: over `repoFiles` with `*.{ts,svelte,rs}` below `apps/web/src`, `packages`, `crates`, `tests` and `e2e`, one pattern each, without build output and the guard's own file, the list of `<path>: <call>` equals `[]`.
- [ ] **Step 2:** Run `bun test tests/repo/notification-guard.test.ts`. Expected: the first two pass, the third fails and names `desktop-notifier.ts`, `use-browser-notifications.svelte.ts` and `use-notification-permission.svelte.ts`.
- [ ] **Step 3:** Change the kept tests first:
  - `attention.test.ts`: `waiting.list(p)` equals `[{ id: idOf("request", "a") }]`, one read, count 1.
  - `fixture-waiting.test.ts`: rows are `{ id }`; adding the same id twice lists it once; seeded rows come before real rows, and an id in both counts once; `clear` keeps the real rows.
  - `composition/notifications.test.ts`: keep `"Attention source counts waiting requests"`; delete the other tests and the unused set-up.
  - `composition/compose.test.ts`: delete the three desktop notification tests; delete `"Container from AppConfig resolves the notifications tokens"` and resolve `WaitingRequestsToken` in the existing `"container from AppConfig"`.
  - `notifications/support.ts`: keep `p` and `row` only.
- [ ] **Step 4:** Delete the listed files and tests. In `wire-notifications.ts` keep the bindings of `WaitingRequestsToken` and `AttentionSourceToken` only; delete `startNotifications` and the tokens `BrowserFeedsToken`, `SystemProblemFeedToken`, `DesktopNotifierToken`, `DesktopNotificationsToken`. In `compose.ts` delete the notifier, `runCommand` and the start step. In the layout delete the permission and browser hooks; in `ProjectHeader.svelte` delete the control and move `ml-auto` to the Settings link.
- [ ] **Step 5:** Reduce `WaitingRequest` to `{ id }`, `seedWaitingRequestSchema` to `projectId` and `requestId`, and delete `feedActive`. 
- [ ] **Step 6:** Give `notifications.check.ts` exactly these tests, none of which needs a recording:
  - `"Waiting request is shown in the page"`: open `/projects/<id>` with no waiting request, expect the title without `(`; call `seedWaitingRequest`; expect the title to match `/^\(1\) /` and `1 waiting for you` to be visible, without navigating.
  - `"Header offers no notification control"`: the level 1 heading is visible; the three texts of the spec have count 0.
  - `"No prefix at zero"`: as today, without the stub.
- [ ] **Step 7:** In `request-count.check.ts` keep `"Waiting requests do not add calls"` without the stub and the feed count: the total for 10 waiting requests equals the total for 1 and is above 0.
- [ ] **Step 8:** In `notifications.journey.ts` delete `Notification links / …` and `Notification permission control / …`; keep both `Tab title badge` journeys. Opening a request by its link stays covered by `Answering in the dialog / Answer a question`.
- [ ] **Step 9:** Delete the four `tests/e2e/notifications.check.ts` entries of `native-actions.json`. Run `bun test tests/repo/native-actions.test.ts tests/repo/journeys.test.ts tests/repo/e2e-tracking.test.ts`. Expected: 0 fail.
- [ ] **Step 10:** Run `bun test tests/repo` and `bun test tests/web/notifications tests/web/composition tests/web/dev-fixture`, now without the stand-in. Expected: 0 fail and no dialog. Then `task lint`. Expected: exit 0.
- [ ] **Step 11:** Commit `feat(notifications)!: ask for attention only in the web app`.

---

## Task 2: Setting — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Modify: `packages/config/src/{app-config,defaults,merge,fields}.ts`, `packages/config/README.md`, `e2e/app.ts`
- Modify: `packages/config/tests/{testing,load.test,fields.test}.ts`, `packages/config/tests/settings/service.test.ts`, `tests/web/composition/answer-recovery.test.ts`

**Interfaces:**
- Produces: `AppConfig`, `Section`, `SettingField` as in Contracts.

- [ ] **Step 1:** In `load.test.ts` replace `"Desktop notifications from each source"` with `"Removed notification setting is ignored"`: with `[notifications]\ndesktop = "off"\n` in the file and `LIVESPEC_NOTIFICATIONS_DESKTOP=maybe`, `load()` succeeds and `"notifications" in config` is false; the same for a file holding `notifications = 1`. Remove `notifications` from the expected defaults there, and `desktop` from `fields.test.ts` and `settings/service.test.ts`.
- [ ] **Step 2:** In `settings/service.test.ts` add `"A leftover notifications table survives a write"`: a file with `[notifications]\ndesktop = false\n`, then a write of `level = "warn"`; the text still contains both lines and the new level.
- [ ] **Step 3:** Run `bun test packages/config`. Expected: the first new test fails with a validation error.
- [ ] **Step 4:** Remove the section from the types, defaults, merge and field table, the row from the README, the variable from `e2e/app.ts`, and the override from `testing.ts` and `answer-recovery.test.ts`.
- [ ] **Step 5:** Run `bun test packages/config tests/web/composition/answer-recovery.test.ts tests/web/settings tests/repo/journeys.test.ts` and `task lint`. Expected: 0 fail, exit 0.
- [ ] **Step 6:** Commit `feat(app-config)!: remove the desktop notification setting`.

---

## Task 3: Recordings — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create and delete: entries under `.e2e/cache/`

**Interfaces:**
- Consumes: the final browser tests of Task 1.

- [ ] **Step 1:** Delete the recordings whose `payload.recordedFor.testId` names a deleted test, and those whose `endAnchors` hold a text of the removed control. By a scan on 2026-12-28 the second set belongs to `connections-projects.journey.ts`, `notifications.journey.ts`, `settings.check.ts` and `projects.check.ts`; scan again first.
- [ ] **Step 2:** Set `CHROME_HEADLESS_SHELL_PATH` to the 159.0.8154.59 binary. Record with `task e2e:journeys:record -- --workers 1 <file>` and `task e2e:technical:record -- --workers 1 <file>` for the files of Step 1. If the model or the binary is missing, stop and report.
- [ ] **Step 3:** Run `bun fmt --no-script .e2e/cache`. Read the `summary` of every new entry: no unrelated text.
- [ ] **Step 4:** Run `task e2e:journeys:replay` and `task e2e:technical:replay`. Expected: exit 0 for both. A stale entry outside Step 1 is recorded again, never edited.
- [ ] **Step 5:** Commit `test(e2e): record the pages without the notification control`.

---

## Task 4: Documents — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Modify: `docs/design/workbench/{01-workflow,10-user-and-web-ui,20-agents,30-platform}.md`, `openspec/specs/notifications/spec.md` (Purpose only)

- [ ] **Step 1:** In `10-user-and-web-ui.md` rewrite the section `Notifications`: attention stays inside the web app; the tab title and the waiting-for-you badge carry the count of requests that need the user's answer; finished workers and passing CI change nothing there; no native dialog, desktop or browser notification (owner decision, 2026-12-28, #453). Keep the heading, because links point to it. In `4. Notifications and chat carry the ask` and `5. Dialog stack` remove "notification" as a source; keep the headings.
- [ ] **Step 2:** In `20-agents.md` replace "notification" in the flow drawing and "desktop notifications" in the Shaping list with the waiting count. In `01-workflow.md` principle 6 becomes "The user's attention is asked for only when an answer is needed". In `30-platform.md` section 1 remove notifications from the live data list.
- [ ] **Step 3:** Replace the Purpose of the living spec: "Defines how the livespec workbench tells the user that an answer is needed: only inside its own pages, through a `(<n>)` tab-title badge next to the waiting-for-you badge of the shell, and never through a native dialog, a desktop notification or a browser notification."
- [ ] **Step 4:** Run `openspec validate webapp-only-notifications` and `rg -n 'osascript|notify-send' docs/design/workbench`. Expected: valid; hits only in `04-change-briefs.md`.
- [ ] **Step 5:** Run `task check`. Expected: exit 0 and no dialog. Commit `docs: attention stays in the web app`.

---

## Scenario → test

- Waiting request is shown in the page → `tests/e2e/notifications.check.ts` "Waiting request is shown in the page"
- Header offers no notification control → `tests/e2e/notifications.check.ts` "Header offers no notification control"
- Repository holds no notification call, Notification call is refused, Similar words are accepted → `tests/repo/notification-guard.test.ts`, same names
- Removed notification setting is ignored → `packages/config/tests/load.test.ts`, same name
- Defaults when nothing is configured → `packages/config/tests/load.test.ts`, existing test without the section
- The mapping is complete and unique → `packages/config/tests/settings/service.test.ts`, existing test without `desktop`
- Container from AppConfig → `tests/web/composition/compose.test.ts` "container from AppConfig"
- Scenarios of `ui-request-frame` › Request dialog → unchanged, existing journeys `request-read.journey.ts` and existing checks
- Every other scenario of "AppConfig value", "Setting value rules" and "App container composition" is copied unchanged and keeps its existing test in `packages/config/tests/` and `tests/web/composition/`; Task 1 and Task 2 delete no test of them.
