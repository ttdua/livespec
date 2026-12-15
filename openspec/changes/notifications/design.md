## Context

- Requests publish `request.opened`, `request.revised`, `request.changes-requested`, `request.answered` and `request.withdrawn`; `RequestsService.listWaiting(projectId)` returns open requests not awaiting a revision with `id`, `ask`, `whyNow`, `round` and `openedAt` in one table read (`packages/requests/src/server/reads.ts`).
- The shell's `waitingForYou` `query.live` (`apps/web/src/lib/features/shell/remote/attention.remote.ts`) yields `AttentionSource.waitingCount` through `liveValue` + `watchEvents`, on `request.opened`/`request.answered` only. The composition root binds `noAttention` (`wire.ts`), the dev server binds `createFixtureAttention()`.
- The app origin is known through `McpOriginToken` (`createMcpOrigin`, set by `main.ts` on listen and by `hooks.server.ts` in dev).
- `openBrowser` and `spawnDetached` (`apps/web/src/lib/server/daemon/browser.ts`) open URLs with `AppConfig.server.browser`.
- Blocking system problems exist only as the derived `system-problem` status reason; no event and no default source.
- The `request` dialog kind is not registered yet (#53–#55); the shell shows "Not found" for unknown kinds.
- Chrome headless shell cannot be granted the notification permission from a journey; Playwright can (`context.grantPermissions`).

## Goals / Non-Goals

**Goals:**
- One rule decides what notifies, shared by the desktop notifier and the browser feed.
- Desktop notifications from the server on macOS and Linux with a working "Open".
- Browser notifications and a tab-title badge with a fixed number of requests per screen (§1b).
- A port for blocking system problems that later changes fill.

**Non-Goals:**
- The `request` dialog kind and its screens (#53–#55).
- Detecting system problems (permission, rebase, worktree, tools).
- Windows desktop notifications; notification history or a notification centre; per-kind preferences.
- A settings form field for `notifications.desktop` (the App tab's fields are fixed by `ui-settings-library`).

## Decisions

1. **Feature folder `apps/web/src/lib/features/notifications/`** with `domain/` (pure), `server/` (ports, services, adapters), `remote/`, `schemas/`, `hooks/`, `components/`, `index.ts`. Mirrors `features/shell`; the notifier is app infrastructure, not a domain package, so no new package.

2. **Pure "newly waiting" rule (`domain/newly-waiting.ts`).** A waiting request is keyed `<id>#<round>`. `newlyWaiting(seen, rows)` returns the rows whose key is not in `seen` and the next `seen` (only keys still waiting, so the set stays bounded). A request that is revised after "request changes" gets round + 1, re-enters `listWaiting` and notifies again; an edit while still waiting keeps the round and does not. Requests already waiting when a tab subscribes or the app starts are seeded into `seen`, so nothing old is replayed. Alternative (notify straight from `request.opened` payloads): rejected, the payload lacks ask/why-now and cannot tell a waiting-again revision from an edit.

3. **`WaitingRequests` port (`server/ports.ts`)**: `list(projectId): Promise<readonly WaitingRequest[]>` with `{ id, ask, whyNow, round }`. The real adapter maps `RequestsService.listWaiting`; the dev fixture binds a fixture adapter. The **requests-backed `AttentionSource`** is `waitingCount = (await waiting.list(p)).length`, bound in the composition root instead of `noAttention`; the dev server keeps overriding attention through `ui.attention`, and its fixture attention reports the explicitly set count, else the number of fixture waiting requests.

4. **Triggers** are the event types `request.opened` and `request.revised` (re-read `listWaiting` of the event's project, one read per event). Badge and feed also re-read on `request.answered`, `request.changes-requested` and `request.withdrawn`, which only lower the count. No other event type is subscribed anywhere in the feature; this is how "finished work and passing CI never notify" holds by construction, and a test publishes those events to prove it.

5. **Desktop notifier service (`server/desktop-notifications.ts`)**: subscribes to the triggers and to the `SystemProblemFeed`, keeps per-project `seen` sets, builds `{ title, body, url }`, and calls the `DesktopNotifier` port without awaiting it (a dialog can stay open for its timeout). At start it seeds `seen` for every project from `WaitingRequests.list` over the project list (one read per project, once), after subscribing, so requests waiting at start and same-round edits after a restart never notify, while requests opened during or after start do. Events of one project are processed one at a time (a per-project promise chain), so back-to-back opens each diff against the previous result. While the `BrowserFeeds` registry reports an active feed for the project it still updates `seen` but sends nothing, so a closed tab never causes a burst. A request is marked seen whether or not the send happened (no origin, tool failure). Started at app start, stopped on dispose, like `RequestLifecycleToken`.

6. **`DesktopNotifier` adapters (`server/desktop-notifier.ts`)**, chosen by `process.platform` in the composition root:
   - macOS: `osascript -e <fixed script> <ask> <whyNow>`; the script reads `item 1/2 of argv`, shows `display dialog` titled `livespec` with buttons `Later`, `Open` (default `Open`) and `giving up after 120`; stdout `button returned:Open` → `openBrowser(url)`. User text only travels as argv, never inside the script, so it cannot inject AppleScript.
   - Linux: `notify-send --app-name=livespec --action=open=Open --wait -- <ask> <whyNow>` with `&`, `<`, `>` escaped; stdout `open` → `openBrowser(url)`.
   - Other platforms, or a spawn error or non-zero exit: one `warn` log per process naming the tool or platform (never the request text), then no-op; never throws.
   - `notifications.desktop = false` binds a no-op notifier. Alternatives `display notification` and `terminal-notifier`: rejected in brainstorm.
   Spawning goes through an injected runner (`(cmd, args) => Promise<{ code, stdout }>`) so tests use a fake.

7. **Deep link**: `notificationLink(origin, projectId, ref)` → `<origin>/projects/<projectId>?d=<kind>:<id>`, the shell's existing deep-link format; a request uses `request:<id>`, a system problem carries its own `DialogRef`. The origin is read from `McpOriginToken` at send time; no origin yet → the desktop notification is skipped with a `debug` log. In the browser the link is relative (same tab).

8. **Browser feed**: `newlyWaiting = query.live(projectIdSchema, …)` in `remote/notifications.remote.ts`, on the app scope like `waitingForYou`. The service seeds a baseline with the current rows, yields `[]` first, then on each request event of the project yields the rows that are waiting now and were not in the baseline (`{ id, round, ask, whyNow }[]`), only when that list changes. The list is cumulative because a `query.live` client keeps only the latest value: two quick changes must not lose a request. The hook keeps a set of shown tags and shows only new ones; it registers in `BrowserFeeds` for its lifetime (unregister in `finally`, also on abort). SvelteKit keeps a live stream open about 30 s after its last reader unmounts, so registration is a lease: the hook creates a `leaseId` per mount, passes it with the project id, and on unmount calls the `leaveNewlyWaiting` command, which releases that lease at once (verify W1). The hook `useBrowserNotifications(projectId)` subscribes only while `Notification.permission === "granted"` and the tab is open, shows `new Notification(ask, { body: whyNow, tag: "request:<id>:<round>" })` per row (a re-notification after a revision has a new tag, so it is not silently merged), and on click calls `window.focus()` and pushes `{ kind: "request", id }` onto the dialog stack (a history entry, like any opened dialog). This payload is the issue's settled exception to "live queries yield versions only": the rows are what the notification shows, so the client never fetches per request.

9. **Permission control** `NotificationsToggle.svelte` in `ProjectHeader`: hidden when `Notification` is undefined; `default` → button "Turn on notifications" calling `Notification.requestPermission()` (user gesture); `granted` → "Notifications on"; `denied` → "Notifications blocked by the browser". No server state. Chrome headless shell reports `denied` and e2e Army cannot grant permissions, so the journeys cover the blocked state and Playwright (`context.grantPermissions`) covers asking, granted display and click.

10. **Tab-title badge**: `useTitleBadge(count)` in the project layout keeps `document.title` as `(<n>) <base>` when n > 0 and `<base>` at 0; it re-applies after a page sets its own `<title>` (a `MutationObserver` on the `<title>` element), so sub-pages like project settings keep their titles. The count comes from the existing `useWaitingForYou`, so no new request.

11. **`SystemProblemFeed` port** (`server/system-problems.ts`): `subscribe(handler: (e: SystemProblemEvent) => void): () => void`, events `{ type: "raised" | "cleared", projectId, key, title, detail, target: DialogRef }`. The notifier notifies on `raised` when `<projectId>/<key>` is not already active and forgets it on `cleared`. Problems ignore the browser-feed suppression and follow `notifications.desktop` like requests. Defaults: `noSystemProblems`; an `InMemorySystemProblems` fake with `raise`/`clear` for tests. It lives in the app feature, not `@livespec/contracts`, because no package publishes problems yet and `domain-contracts` stays unchanged; the owning change can promote it.

12. **Config**: new `AppConfig.notifications.desktop` (boolean, default `true`, `[notifications] desktop`, `LIVESPEC_NOTIFICATIONS_DESKTOP`, settings field `desktop`). `e2e.config.ts` and `playwright.config.ts` set `LIVESPEC_NOTIFICATIONS_DESKTOP=0`.

13. **Dev fixture**: a fixture `WaitingRequests` store and a `seedWaitingRequest({ projectId, requestId, ask, whyNow })` command that stores the row and publishes `request.opened` for that project, so the badge, title and feed update live without real requests (a real request needs a started change and resolvable evidence). `resetFixture` clears the store. The journey allowlist in `tests/repo/journeys-check.ts` gains `seedWaitingRequest`.

14. **Tests**: domain and services with `bun test` and fakes (`InMemoryEventBus`, fake runner, fake notifier, `InMemorySystemProblems`); composition with `wireApp` fakes; Playwright for the live transport, request counts, browser notification display and click (granted permission, `Notification` stubbed by an init script); e2e Army journeys for the user scenarios (matrix in `tasks.md`).

## Risks / Trade-offs

- [macOS dialog steals focus and stacks when many requests open at once] → one dialog per request with a 120 s give-up; a burst is rare because requests wait on the user. Revisit with a queue if it proves noisy.
- [`notify-send --wait` without a notification daemon supporting actions returns at once with no output] → treated as "Later"; the badge and browser still show the request.
- [Desktop suppression depends on an open feed, which requires browser permission] → intended: without permission the browser cannot notify, so the desktop does.
- [Tab open but in the background with permission granted] → the browser notification shows; no desktop notification (brainstorm key decision 2).
- [In-memory `seen` is lost on restart] → decision 5 re-seeds it from the waiting list at start, so requests waiting at start are not re-notified; the badge still counts them.
- [Notification links show "Not found" until #53 registers the `request` kind] → expected; the journey checks the dialog names `request` and the id, and #53's own journeys cover the content.
- [Chrome headless shell reports `denied` (probed: `Notification.permission` is `denied`, `requestPermission()` resolves `default`)] → the user journey checks the blocked state; the granted path is a Playwright technical check with granted permission and a stubbed `Notification`.

## Migration Plan

No data migration. Existing `config.toml` files stay valid (new optional section). Rollback is reverting the change; the attention source falls back to `noAttention`.

## Open Questions

None.
