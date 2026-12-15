## 1. `notifications.desktop` setting in `@livespec/config`

Blocked by: none

- [x] 1.1 Add the `notifications` section (`desktop`, boolean, default true, file key `desktop`, env `LIVESPEC_NOTIFICATIONS_DESKTOP`, field name `desktop`) to `packages/config/src/app-config.ts` (`AppConfig`, `Section`, `SECTIONS`), `defaults.ts`, `fields.ts` (`SETTING_NAMES`, `SPECS`); tests in `load.test.ts`/`fields.test.ts` for "Defaults when nothing is configured", "Desktop notifications from each source" and "The mapping is complete and unique"
- [x] 1.2 Update every exhaustive `AppConfig`/settings-view fixture that breaks (`packages/config/src/testing.ts`, `settings/service.test.ts`, web settings tests) and the settings table in `packages/config/README.md`

## 2. Notifications domain and server services

Blocked by: none

- [ ] 2.1 `apps/web/src/lib/features/notifications/domain/`: `newly-waiting.ts` (`<id>#<round>` keys, `newlyWaiting(seen, rows)`), `link.ts` (`notificationLink(origin, projectId, ref)`), `escape.ts` (markup escape for `notify-send`); `bun test` under `tests/web/notifications/`
- [ ] 2.2 `server/ports.ts` (`WaitingRequests`, `DesktopNotifier`, `DesktopNotification`), `server/system-problems.ts` (`SystemProblemFeed`, `noSystemProblems`, `InMemorySystemProblems`), `server/browser-feeds.ts` (per-project listener count) with tests
- [ ] 2.3 `server/desktop-notifier.ts`: `osascriptNotifier`, `notifySendNotifier`, `unsupportedNotifier`, `silentNotifier` over an injected command runner and `openBrowser`; tests for every macOS, Linux and fail-quietly scenario with a fake runner and a capturing `Logger`
- [ ] 2.4 `server/request-notifier.ts`, `server/problem-notifier.ts` and `server/desktop-notifications.ts` composing them: the desktop notification service (start seeding per project, per-project serial processing, feed suppression with `seen` update, system problems by `<projectId>/<key>`, origin lookup, `stop()`); tests on `InMemoryEventBus` for "Only answers needed notify", "Nothing else notifies", "No double notification with an open tab" and "Blocking system problems"
- [ ] 2.5 `server/newly-waiting-feed.ts`: async generator for the live feed (baseline, first `[]`, cumulative list of newly waiting rows, one read per project event, register/unregister in `BrowserFeeds`, abort) with tests for the "Newly-waiting live feed" scenarios except 404
- [ ] 2.6 `server/attention.ts`: `waitingAttention(waiting)` implementing the shell's `AttentionSource` by count; `features/notifications/index.ts` exports for client-safe items only

## 3. Waiting-for-you badge listens to every request event

Blocked by: none

- [ ] 3.1 Extend the watched events in `apps/web/src/lib/features/shell/server/attention.service.ts` to `request.opened`, `request.revised`, `request.changes-requested`, `request.answered`, `request.withdrawn`; test "Badge drops when a request stops waiting" in `tests/web/shell/attention.service.test.ts`

## 4. Composition wiring

Blocked by: 1, 2

- [ ] 4.1 Tokens in `apps/web/src/lib/server/composition/tokens.ts` (`WaitingRequestsToken`, `BrowserFeedsToken`, `SystemProblemFeedToken`, `DesktopNotifierToken`, `DesktopNotificationsToken`) and `wire-notifications.ts` binding them; `WireAdapters` gains optional `desktopNotifier` and `systemProblems`; `AttentionSourceToken` defaults to `waitingAttention` over the requests service
- [ ] 4.2 Notifier choice in `compose.ts` from `config.notifications.desktop`, `process.platform` (passed in, not read in the wiring) and `config.server.browser` with `spawnDetached`; `startNotifications(r)` app-start step next to `startRequests`, disposal stops it
- [ ] 4.3 `tests/web/composition/notifications.test.ts`: "Default attention source reports nothing", "Attention source counts waiting requests", "Desktop notifications off binds a silent notifier", "Desktop notification service stops on dispose", "Default feed is silent", "Container from AppConfig" token list in `compose.test.ts`

## 5. Live feed remote and browser UI

Blocked by: 2, 4

- [ ] 5.1 `features/notifications/server/feed-project-id.ts` (`parseFeedProjectId`, kit-free, unit-tested) and `remote/notifications.remote.ts`: `newlyWaiting = query.live(projectIdSchema, …)` on the app scope, `error(404)` for a malformed id
- [ ] 5.2 Hooks: `use-notification-permission.svelte.ts`, `use-browser-notifications.svelte.ts` (subscribe only when granted, `Notification` per row with tag `request:<id>:<round>`, click → focus and `getDialogStack().open({ kind: "request", id })`), `use-title-badge.svelte.ts` (`(n) ` prefix with `MutationObserver` on `<title>`, base `livespec`)
- [ ] 5.3 `components/NotificationsToggle.svelte` in `ProjectHeader.svelte`; mount the browser-notification and title-badge hooks in `apps/web/src/routes/projects/[project]/+layout.svelte` from `useWaitingForYou`

## 6. Dev fixture and test configuration

Blocked by: 4

- [ ] 6.1 Fixture waiting-requests store in `features/dev-fixture/server/fixture-waiting.ts`; `seedWaitingRequest` command in `remote/fixture.remote.ts` (stores the row, publishes `request.opened`); fixture `WaitingRequests` and attention (explicit count, else fixture waiting rows) bound through the dev `ui` adapters; `resetFixture` clears it; tests in `tests/web/dev-fixture/`
- [ ] 6.2 Add `seedWaitingRequest` to `tests/journeys/support/seed.ts` and to `SEED_ALLOWED` in `tests/repo/journeys-check.ts` ("Waiting requests are seeded through the fixture")
- [ ] 6.3 Set `LIVESPEC_NOTIFICATIONS_DESKTOP=0` in `e2e.config.ts` (`app.command.env`) and `playwright.config.ts` (`webServer.env`)

## 7. Technical checks (Playwright)

Blocked by: 5, 6

- [ ] 7.1 `tests/e2e/notifications.e2e.ts` with `context.grantPermissions(["notifications"])` and an init-script `Notification` stub: "Granted permission shows the notification", "Clicking a browser notification opens the dialog", "Asking for permission", "No permission, no feed", "No notification support", "No prefix at zero", "Unknown project feed"
- [ ] 7.2 `tests/e2e/request-count.e2e.ts` (or a sibling): the project screen with 1 and 10 waiting requests makes the same number of remote calls, and the title badge adds none

## 8. User journeys

Blocked by: 5, 6

- [ ] 8.1 `tests/journeys/notifications.journey.ts`: one journey per user scenario of the matrix in `plan.md`
- [ ] 8.2 Record with `bun run test:journeys --workers 1` (model from the shell), replay with `bun run test:journeys:replay`, review and commit the new `.e2e/cache/` entries

## 9. Full gate

Blocked by: 1, 2, 3, 4, 5, 6, 7, 8

- [ ] 9.1 `bun run check`, `bun run test:e2e` and `bun run test:journeys:replay` all pass
