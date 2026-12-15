# notifications Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`notifications`, `composition-root`, `ui-shell-dialogs`, `app-config`, `user-journeys`) and `design.md` (decisions 1–14).

**Goal:** Tell the user when an answer is needed: desktop notifications from the server, browser notifications and a tab-title badge in the open tab, each carrying the ask and why-now line and opening the request dialog's deep link.

**Architecture:** A new web feature `apps/web/src/lib/features/notifications/` holds a pure `domain/` (newly-waiting diff, link, escaping), `server/` services over ports (`WaitingRequests`, `DesktopNotifier`, `SystemProblemFeed`, `BrowserFeeds`) and adapters (`osascript`, `notify-send`), a thin `remote/` live query, and hooks/components for the project screen. The composition root binds a requests-backed `AttentionSource`, the notifier chosen from `AppConfig.notifications.desktop` and the platform, and starts the desktop notification service at app start. The dev fixture seeds waiting requests for journeys.

**Tech Stack:** Bun, TypeScript, SvelteKit 3 remote functions (`query.live`), Svelte 5 runes, Valibot, `node:child_process`, `bun:test`, Playwright (technical checks), e2e Army (journeys).

## Global Constraints

- Bun only; exact versions; no new dependency. Tools used at runtime: `osascript`, `notify-send`, and `server.browser` (`open`/`xdg-open`).
- `#lib` imports, never `$lib`; components never import `*.remote.ts`; one `use…()` per hook file returning an exported interface (`svelte-coding-standards`).
- Every remote argument has a Valibot schema; the live feed resolves app-lifetime services from `appScope()` and reads the abort signal before the first await (like `attention.remote.ts`).
- Only `@livespec/config` reads the process environment; the platform reaches the wiring through `ProcessInput.platform`.
- Logs never carry the ask or why-now text: ids, kinds, tool or platform names only.
- Fixed copy: dialog title `livespec`; buttons `Later`, `Open`; give-up `120` seconds; "Turn on notifications", "Notifications on", "Notifications blocked by the browser"; title prefix `(<n>) `, base `livespec`.
- Deep link: `<origin>/projects/<projectId>?d=<kind>:<id>`; request kind `request`.
- Lint strict in production code; suppressions need an owner-approved `lint/exceptions.json` entry (ask first).
- English for code, docs and commits; commit after each task; TDD.

## Review Focus

- **Ask text starting with `-` or containing markup/quotes** → never an option or script; `desktop-notifier.test.ts` "Request text cannot add options" and "Request text cannot change the script" (Task 2).
- **Burst of opens in one project before the first read finishes** → each notifies once, none twice; `desktop-notifications.test.ts` "Back-to-back requests both notify" with a slow fake `WaitingRequests` (Task 2).
- **Tab closes while requests were opened** → no burst afterwards; "Closed tab hands back to the desktop" (Task 2).
- **Project removed while the service holds its `seen` set** → `project.removed` drops the set; test "Removed project forgets its state" in `desktop-notifications.test.ts` (Task 2).
- **Feed aborted before its first read resolves** → listener count returns to 0; test "Abort before the first value" in `newly-waiting-feed.test.ts` (Task 2).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AppConfig.notifications` | modified | `notifications: Readonly<{ desktop: boolean }>`; `Section` adds `"notifications"`; `SECTIONS` ends with `"notifications"` | yes (package API) |
| config key `notifications.desktop` | new | TOML `[notifications] desktop = <bool>`; env `LIVESPEC_NOTIFICATIONS_DESKTOP` (`true`/`false`/`1`/`0`); default `true`; settings field `desktop` (`SETTING_NAMES` adds `"desktop"`) | yes |
| `WaitingRequest` | new | `Readonly<{ id: RequestId; round: number; ask: string; whyNow: string }>` (`features/notifications/server/ports.ts`) | no |
| `WaitingRequests` | new | `{ list(projectId: ProjectId): Promise<readonly WaitingRequest[]> }` | no |
| `waitingRequestsOf` | new | `(requests: Pick<RequestsService, "listWaiting">) => WaitingRequests` | no |
| `waitingAttention` | new | `(waiting: WaitingRequests) => AttentionSource` (count of `list`) | no |
| `DesktopNotification` | new | `Readonly<{ title: string; body: string; url: string; kind: "request" \| "system-problem"; id: string }>` | no |
| `DesktopNotifier` | new | `{ notify(n: DesktopNotification): void }` (fire and forget, never throws) | no |
| `CommandRunner` | new | `(cmd: string, args: readonly string[]) => Promise<{ code: number \| null; stdout: string }>`; rejects when the command cannot be spawned (`server/command-runner.ts`, `runCommand` over `node:child_process.spawn`) | no |
| notifier factories | new | `osascriptNotifier(deps: NotifierDeps)`, `notifySendNotifier(deps: NotifierDeps)`, `unsupportedNotifier(platform: string, logger: Logger)`, `silentNotifier: DesktopNotifier` | no |
| `desktopNotifierFor` | new | `(o: { enabled: boolean; platform: NodeJS.Platform; deps: NotifierDeps }) => DesktopNotifier` | no |
| `SystemProblemEvent` | new | `Readonly<{ type: "raised" \| "cleared"; projectId: ProjectId; key: string; title: string; detail: string; target: DialogRef }>` (`DialogRef` from `features/dialogs/domain`) | no |
| `SystemProblemFeed` | new | `{ subscribe(h: (e: SystemProblemEvent) => void): () => void }`; `noSystemProblems`; `class InMemorySystemProblems implements SystemProblemFeed { raise(e: Omit<SystemProblemEvent,"type">): void; clear(projectId: ProjectId, key: string): void }` | no (promotable by the owning change) |
| `BrowserFeeds` | new | `{ add(projectId: ProjectId): () => void; active(projectId: ProjectId): boolean }` | no |
| `DesktopNotifications` | new | `startDesktopNotifications(deps: { bus: EventBus; waiting: WaitingRequests; projects: { list(): Promise<readonly { id: ProjectId }[]> }; feeds: BrowserFeeds; problems: SystemProblemFeed; notifier: DesktopNotifier; origin: { get(): string \| undefined }; logger: Logger }): Promise<{ stop(): void }>` | no |
| `newlyWaiting` (domain) | new | `(seen: ReadonlySet<string>, rows: readonly WaitingRequest[]) => { fresh: readonly WaitingRequest[]; seen: ReadonlySet<string> }`; key `` `${id}#${round}` `` | no |
| `notificationLink` | new | `(origin: string \| undefined, projectId: string, ref: DialogRef) => string` → `` `${origin ?? ""}/projects/${encodeURIComponent(projectId)}?d=${formatDialogRef({ kind: ref.kind, id: encodeURIComponent(ref.id) })}` `` (literal `:`, the shell's `parseDialogRef` reads it) | no |
| `escapeMarkup` | new | `(text: string) => string` escapes `&`, `<`, `>` | no |
| `newlyWaitingStream` | new | `(deps: { waiting: WaitingRequests; bus: EventBus; feeds: BrowserFeeds }, projectId: ProjectId, abort: AbortSignal) => AsyncGenerator<readonly WaitingRequest[]>`; yields the cumulative list of rows waiting now and absent from the baseline taken at start, only when it changes | no |
| `parseFeedProjectId` | new | `(raw: string) => ProjectId \| undefined` via `parseId("project", raw)` (kit-free, `server/feed-project-id.ts`); the remote calls `error(404, "Project not found")` on `undefined` | no |
| `NotifierDeps` | new | `Readonly<{ run: CommandRunner; open: (url: string) => void; logger: Logger }>` | no |
| Remote `newlyWaiting` | modified (iteration 2) | `query.live(feedArgSchema) → readonly WaitingRequest[]`, `feedArgSchema = { projectId: string(1..64); leaseId: string(1..64) }` in `features/notifications/schemas/feed.schema.ts`; malformed project id → 404 | no |
| Remote `leaveNewlyWaiting` | new (iteration 2) | `command(feedArgSchema) → void`; releases the lease at once, idempotent | no |
| `BrowserFeeds` | modified (iteration 2) | `add(projectId, leaseId?)` returns a release; `release(leaseId)`; `active(projectId)` | no |
| Tokens | new | `WaitingRequestsToken`, `BrowserFeedsToken`, `SystemProblemFeedToken`, `DesktopNotifierToken`, `DesktopNotificationsToken` in `composition/tokens.ts` | no |
| `WireAdapters` | modified | adds `desktopNotifier?: DesktopNotifier`, `systemProblems?: SystemProblemFeed`; `attention` absent → `waitingAttention` | no |
| `composeApp` deps / `UiAdapters` | modified | `UiAdapters` adds `waitingRequests?: WaitingRequests`; compose passes `desktopNotifier` chosen by `desktopNotifierFor({ enabled: config.notifications.desktop, platform: deps.input.platform, … })` | no |
| `NotificationPermission` context | new (deviation, internal) | `[getNotificationPermission, setNotificationPermission] = createContext<NotificationPermissionState>()`; the project layout sets one shared state. Reason: toggle and feed hook must see the same permission (task review) | no |
| `WaitingBadge` props | modified (deviation, internal) | `{ count: number }` instead of `{ projectId }`. Reason: one `useWaitingForYou` per header, shared with the title badge | no |
| `startNotifications` | new | `(r: Resolver) => Promise<void>` app-start step after `startRequests` | no |
| `DesktopNotificationsToken` value | new (deviation, internal) | `{ ready: Promise<void>; stop(): void }`. Reason: DI singleton factories are sync while `startDesktopNotifications` is async; `startNotifications` awaits `ready`, `stop()` waits for a pending start | no |
| Fixture `seedWaitingRequest` | new | command `{ projectId: string; requestId: string; ask: string; whyNow: string; round?: number }` → `void`; publishes `request.opened` (`kind: "question"`) for the project | no (dev only) |
| Journey seed helper | modified | `seedWaitingRequest(browser, row)` in `tests/journeys/support/seed.ts`; `SEED_ALLOWED` adds it | no |

---

## Task 1: `notifications.desktop` setting — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/config/src/app-config.ts`, `defaults.ts`, `fields.ts`, `testing.ts`, `README.md`
- Test: `packages/config/src/load.test.ts`, `fields.test.ts`, `settings/service.test.ts`; any test with an exhaustive `AppConfig` literal (the type checker lists them after Step 3)

**Interfaces:** Produces `AppConfig.notifications.desktop` (Contracts).

- [ ] **Step 1:** Failing tests: "Defaults when nothing is configured" asserts `config.notifications.desktop === true`; "Desktop notifications from each source" — env `LIVESPEC_NOTIFICATIONS_DESKTOP=0` → `false`; file `[notifications]\ndesktop = false` → `false`; file `desktop = "off"` → load fails with message containing `config.toml: notifications.desktop`; "The mapping is complete and unique" adds `desktop` → `notifications.desktop`, not secret.
- [ ] **Step 2:** `bun test packages/config` → FAIL on the new assertions.
- [ ] **Step 3:** Add the section, default, `"desktop"` in `SETTING_NAMES` and a boolean spec `{ section: "notifications", prop: "desktop", fileKey: "desktop", env: "LIVESPEC_NOTIFICATIONS_DESKTOP", schema: v.boolean(), rule: "must be a boolean", coerce: asBoolean }`; fix `testing.ts` and broken fixtures; README row `notifications.desktop | desktop | no`.
- [ ] **Step 4:** `bun test packages/config tests/web/settings && bun run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(config): notifications.desktop setting`.

---

## Task 2: Notifications domain and server services — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create under `apps/web/src/lib/features/notifications/`: `domain/newly-waiting.ts`, `domain/link.ts`, `domain/escape.ts`, `domain.ts` (re-exports), `server/ports.ts`, `server/system-problems.ts`, `server/browser-feeds.ts`, `server/command-runner.ts`, `server/desktop-notifier.ts`, `server/desktop-notifications.ts`, `server/newly-waiting-feed.ts`, `server/attention.ts` (`waitingRequestsOf`, `waitingAttention`), `index.ts`
- Test: `tests/web/notifications/{newly-waiting,link,escape,browser-feeds,system-problems,desktop-notifier,request-notifier,problem-notifier,desktop-notifications,newly-waiting-feed,attention}.test.ts`

**Interfaces:**
- Consumes: `EventBus`, `Logger`, `RequestId`, `ProjectId` (`@livespec/contracts`), `InMemoryEventBus`, `noopLogger` (`@livespec/contracts/fakes`), `RequestsService.listWaiting` (`@livespec/requests`), `DialogRef`, `formatDialogRef` (`features/dialogs/domain.ts`), `AttentionSource` (`features/shell/server/attention.ts`), `liveValue`-style abort handling from `#lib/server/live/signal-stream.ts`, `watchEvents` (`#lib/server/live/watch-events.ts`).
- Produces: every non-UI Contracts entry above.

- [ ] **Step 1 (domain):** Failing tests: `newlyWaiting(new Set(), [a1])` → fresh `[a1]`, seen `{"a#1"}`; `newlyWaiting({"a#1"}, [a1, b1])` → fresh `[b1]`; `newlyWaiting({"a#1"}, [a2])` → fresh `[a2]` (round 2 re-notifies); `newlyWaiting({"a#1","b#1"}, [b1])` → seen `{"b#1"}` (pruned). `notificationLink("http://127.0.0.1:4310","p-1",{kind:"request",id:"r-7"})` → `"http://127.0.0.1:4310/projects/p-1?d=request:r-7"` ("Link of a request"). `escapeMarkup("a <b> & c")` → `"a &lt;b&gt; &amp; c"`. Run `bun test tests/web/notifications` → FAIL; implement; → PASS.
- [ ] **Step 2 (ports and small adapters):** Tests: `BrowserFeeds` — `add(p)` twice then one release → `active(p)` true, both released → false, release idempotent. `InMemorySystemProblems` delivers `raised`/`cleared` to subscribers and stops after unsubscribe; `noSystemProblems.subscribe` returns a no-op. `waitingRequestsOf` maps `RequestRow` → `{ id, round, ask, whyNow }` with one `listWaiting` call; `waitingAttention(...).waitingCount(p)` → row count. Implement; PASS.
- [ ] **Step 3 (notifier tests):** `desktop-notifier.test.ts` with a fake `CommandRunner` recording calls, a fake `open` and a capturing logger:
  - macOS "Open opens the dialog's link": runner returns `{ code: 0, stdout: "button returned:Open, gave up:false\n" }` → `open` called once with the url. "Later does nothing": `button returned:Later, gave up:false`. "Time-out does nothing": `button returned:, gave up:true`. "Request text cannot change the script": args are `["-e", SCRIPT, "--", ask, body]` with `SCRIPT` equal to the exported constant and `ask` passed unchanged (deviation: `--` added in apply; `osascript` parses a leading-`-` argument as an option, verified on macOS: `osascript -e "$S" -x b` → "illegal option", with `--` → argv `-x`).
  - Linux "Open action opens the dialog's link": stdout `"open\n"` → `open(url)`; "Dismissed notification does nothing": stdout `""`; "Request text cannot add options": args equal `["--app-name=livespec", "--action=open=Open", "--wait", "--", "--hint=int:x:1", "a &lt;b&gt; &amp; c"]`.
  - "Missing tool is logged once": runner rejects twice → one `warn` with fields `{ tool: "notify-send" }` and no message containing the ask. "Failing osascript is logged once": `{ code: 1 }` twice → one `warn` `{ tool: "osascript" }`, `open` not called. "Unsupported platform": `desktopNotifierFor({ enabled: true, platform: "win32" })` → `notify` twice runs nothing, one `warn` `{ platform: "win32" }`. `desktopNotifierFor({ enabled: false, … })` runs nothing.
- [ ] **Step 4:** Implement `server/command-runner.ts` and `server/desktop-notifier.ts`. `SCRIPT` (exact, exported):
  ```applescript
  on run argv
    return display dialog ((item 1 of argv) & return & return & (item 2 of argv)) with title "livespec" buttons {"Later", "Open"} default button "Open" giving up after 120
  end run
  ```
  `osascript` prints the returned record as `button returned:Open, gave up:false`; `Open` with `gave up:false` → `open(url)`. Request text only travels in argv. `notify` never awaits: `void run(...).then(...).catch(...)`. Tests → PASS.
- [ ] **Step 5 (service tests):** `desktop-notifications.test.ts` on `InMemoryEventBus`, a mutable fake `WaitingRequests`, a fake projects list, `BrowserFeeds`, `InMemorySystemProblems`, a recording notifier, an origin `{ get: () => "http://o" }`. Helper `open(p, row)` pushes the row and publishes `request.opened`. Tests, one per scenario: "Opened question notifies" (blocking and non-blocking rows each notify, `title === ask`, `body === whyNow`, `url === "http://o/projects/p?d=request:<id>"`); "Revision after requested changes notifies again" (row round 1 → removed on `request.changes-requested` → round 2 on `request.revised` → 2 notifications); "Edit of a waiting request does not notify again" (same round revised → 1); "Edit after a restart does not notify" (row present before `start`, then `request.revised` same round → 0); "Finished work and passing CI never notify" (publish every listed event type; also add a row to the fake before publishing so a wrong subscription would notify → 0); "Requests waiting at start are not replayed" (2 before start, 1 after → only the third); "Back-to-back requests both notify" (fake `list` resolves after a microtask delay; two opens without awaiting → 2, distinct ids); "Open tab takes over" (`feeds.add(p)` → 0 notifications); "Closed tab hands back to the desktop" (add, open A, release, open B → only B); "Raised problem notifies once" (raise twice → 1, url ends `/projects/p?d=change:c1`); "Cleared problem can notify again"; "Same key in two projects"; "No origin yet" (origin `undefined` → 0 notifications, one `debug`, then origin set and a same-round revision → still 0); "Removed project forgets its state" (`project.removed` then open with a reused id → notifies); `stop()` → later events notify nothing. Run → FAIL.
- [ ] **Step 6:** Implement three units: `requestNotifier` (`server/request-notifier.ts`: per-project `seen` and promise chain; `seed(projectId)` enqueues the seed read as the chain's first link; a project with no chain yet starts with an empty `seen`, so its first request notifies), `problemNotifier` (`server/problem-notifier.ts`: raised keys), and `startDesktopNotifications` composing them: subscribe to `request.opened`, `request.revised`, `request.changes-requested`, `request.answered`, `request.withdrawn`, `project.removed` and the problem feed, then call `seed` for every listed project, so events that arrive during seeding queue behind the seed read; on a trigger (`opened`/`revised`) diff with `newlyWaiting` and notify each fresh row unless `feeds.active(p)` or no origin; on the other request events only update `seen`; problems keyed `` `${projectId}/${key}` ``, marked raised before sending. Handler errors are logged at `error` with the event id, never thrown. Tests → PASS.
- [ ] **Step 7 (feed tests):** `newly-waiting-feed.test.ts`: "Feed yields a newly waiting request" (first `[]`, then `[{ id, round, ask, whyNow }]`); "One read per event" (3 rows, count calls of `list` after the first value: one per event, yields only the 4th); "Other projects' events are ignored by the feed" (no extra `list` call, nothing yielded within a tick); "Aborted feed stops listening" (`feeds.active(p)` true while iterating, false after `abort()`); "Abort before the first value" (abort while the first `list` is pending → active false); "Finished work and passing CI never notify" (publish the non-request events of that scenario plus `request.answered` for a row outside the baseline → nothing yielded after `[]`); "Two quick opens are both kept" (two opens before reading → the next value holds both). Implement with `signalStream(watchEvents(bus, REQUEST_EVENTS, e => e.projectId === p), abort)`; register in `feeds` before the first read and release in `finally`; compare lists by their `id#round` keys and skip unchanged ones. → PASS.
- [ ] **Step 8:** `bun test tests/web/notifications && bun run typecheck && bun run lint` → PASS. Commit `feat(notifications): domain, desktop notifier and services`.

---

## Task 3: Badge listens to every request event — implements 3

**Covers:** 3.1
**Difficulty:** Easy
**Blocked by:** none

**Files:** Modify `apps/web/src/lib/features/shell/server/attention.service.ts`; Test `tests/web/shell/attention.service.test.ts`

- [ ] **Step 1:** Failing test "Badge drops when a request stops waiting": count 2 yielded, set fake count 1, publish `request.withdrawn` for the project → next value 1; same with `request.changes-requested`; and `request.revised` re-reads.
- [ ] **Step 2:** `bun test tests/web/shell/attention.service.test.ts` → FAIL.
- [ ] **Step 3:** Watch `["request.opened", "request.revised", "request.changes-requested", "request.answered", "request.withdrawn"]`.
- [ ] **Step 4:** Test → PASS. Commit `feat(shell): badge follows every request event`.

---

## Task 4: Composition wiring — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `apps/web/src/lib/server/composition/wire-notifications.ts`
- Modify: `tokens.ts`, `wire.ts` (`WireAdapters`, attention default, call `wireNotifications`), `compose.ts` (`UiAdapters.waitingRequests`, notifier choice, `await startNotifications(scope)` after `startRequests(scope)`)
- Test: `tests/web/composition/notifications.test.ts`, `tests/web/composition/compose.test.ts`, `tests/web/composition/wire.test.ts`

**Interfaces:**
- Consumes: Task 2 contracts, `RequestsToken`, `ProjectsToken`, `EventBusToken`, `LoggerToken`, `McpOriginToken`, `openBrowser`/`spawnDetached` (`#lib/server/daemon/browser.ts`), `AppConfig.notifications.desktop`, `ProcessInput.platform`.
- Produces: tokens and `startNotifications` (Contracts).

- [ ] **Step 1:** Failing tests in `notifications.test.ts` using the `setup()` pattern of `tests/web/composition/requests.test.ts` (copy its `MODULES`, `startChange`, `question`), wiring a recording `desktopNotifier` and an `InMemorySystemProblems`, calling `startRequests(app)` and `await startNotifications(app)` and setting `McpOriginToken` to `http://o`; positive control first: one question notifies once; "Attention source counts waiting requests" (two questions in `p` → `AttentionSourceToken` gives 2 for `p`, 0 for another id); "Desktop notification service stops on dispose" (after `app.dispose()`, opening a question on the bus and raising a problem → recorder empty); "Default feed is silent" (no `systemProblems` → `SystemProblemFeedToken` is `noSystemProblems`). In `compose.test.ts`: "Default attention source reports nothing" stays (now a requests-backed source on an empty store → 0); "Desktop notifications off binds a silent notifier" (`AppConfig` with `notifications.desktop: false`, a runner spy injected through `deps.runCommand`, origin set, never called after opening a question; the same with `true` on `platform: "linux"` calls it once); "Container from AppConfig" resolves the five new tokens. `wire.test.ts`: an explicit `attention` adapter still wins.
- [ ] **Step 2:** `bun test tests/web/composition` → FAIL.
- [ ] **Step 3:** Implement: `wireNotifications(b, a)` binds `WaitingRequestsToken` (`a.waitingRequests ?? waitingRequestsOf(r.resolve(RequestsToken))`), `BrowserFeedsToken` (singleton), `SystemProblemFeedToken` (`a.systemProblems ?? noSystemProblems`), `DesktopNotifierToken` (`a.desktopNotifier ?? silentNotifier`), `DesktopNotificationsToken` (singleton with `dispose: s => s.stop()`, created by `startNotifications`); `AttentionSourceToken` default `waitingAttention(r.resolve(WaitingRequestsToken))`. In `compose.ts` build `desktopNotifierFor({ enabled: config.notifications.desktop, platform: deps.input.platform, deps: { run: deps.runCommand ?? runCommand, open: url => openBrowser(url, { command: config.server.browser, spawn: spawnDetached, log: m => logger.warn(m) }), logger } })`; add optional `runCommand?: CommandRunner` to compose deps for tests.
- [ ] **Step 4:** `bun test tests/web/composition && bun run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(composition): wire notifications and the waiting attention source`.

---

## Task 5: Live feed remote and browser UI — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** Task 2, Task 4

**Files:**
- Create: `features/notifications/remote/notifications.remote.ts`, `hooks/use-notification-permission.svelte.ts`, `hooks/use-browser-notifications.svelte.ts`, `hooks/use-title-badge.svelte.ts`, `components/NotificationsToggle.svelte`
- Modify: `features/notifications/index.ts`, `features/shell/components/ProjectHeader.svelte`, `apps/web/src/routes/projects/[project]/+layout.svelte`
- Create: `features/notifications/server/feed-project-id.ts`
- Test: `tests/web/notifications/feed-project-id.test.ts`, `tests/web/notifications/title.test.ts` (pure title helper)

**Interfaces:**
- Consumes: `newlyWaitingStream`, `BrowserFeedsToken`, `WaitingRequestsToken`, `EventBusToken`, `projectIdSchema` (`features/shell/schemas/project-id.schema.ts`), `useWaitingForYou` (`features/shell`), `getDialogStack` (`features/dialogs`).
- Produces: `NotificationsToggle`, `useBrowserNotifications(projectId: () => string): void`, `useTitleBadge(count: () => number): void`, `useNotificationPermission(): NotificationPermissionState` with `interface NotificationPermissionState { readonly state: NotificationPermission | "unsupported"; request(): Promise<void> }`, pure `badgedTitle(base: string, count: number): string` in `domain/title.ts`.

- [ ] **Step 1:** Failing tests: `badgedTitle("Project settings", 1)` → `"(1) Project settings"`; `badgedTitle("(3) X", 0)` → `"X"` (strips an old prefix); `badgedTitle("", 2)` → `"(2) livespec"`. `parseFeedProjectId("bad id")` returns `undefined` and a valid id returns the branded id (`tests/web/notifications/feed-project-id.test.ts`); "Unknown project feed" end to end is in Task 7.
- [ ] **Step 2:** Run → FAIL. Implement `domain/title.ts`, the remote (mirror `attention.remote.ts`), the hooks (permission read on mount; feed instance created only when `state === "granted"`; for each new array element `new Notification(row.ask, { body: row.whyNow, tag: \`request:${row.id}:${row.round}\` })` with `onclick = () => { window.focus(); stack.open({ kind: "request", id: row.id }); }`; title hook writes `document.title` only when `badgedTitle(base, count) !== document.title` and re-applies via a `MutationObserver` on `document.head`, so its own write does not loop; the browser hook keeps a `Set` of shown tags and shows only rows whose tag is new), the toggle (copy from Global Constraints) and mount points.
- [ ] **Step 3:** `bun test tests/web/notifications && bun run typecheck && bun run lint` → PASS. Commit `feat(notifications): browser notifications, permission control and title badge`.

---

## Task 6: Dev fixture and test configuration — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 4

**Files:**
- Create: `apps/web/src/lib/features/dev-fixture/server/fixture-waiting.ts`
- Modify: `features/dev-fixture/server/handles.ts`, `fixture-attention.ts`, `fixture-reset.ts`, `remote/fixture.remote.ts`, `tests/journeys/support/seed.ts`, `tests/repo/journeys-check.ts`, `e2e.config.ts`, `playwright.config.ts`
- Test: `tests/web/dev-fixture/fixture-waiting.test.ts`, `fixture-attention.test.ts`, `tests/repo/journeys.test.ts`

**Interfaces:** Consumes `WaitingRequests`, `EventBus`. Produces `seedWaitingRequest` (Contracts), `UiAdapters.waitingRequests` set by `devFixtureAdapters`.

- [ ] **Step 1:** Failing tests: the fixture store lists seeded rows per project oldest first and is empty after `clear()`; fixture attention returns the explicitly set count when set, else the seeded row count; `journeys.test.ts` accepts `seedWaitingRequest` in `support/seed.ts` and still refuses an unknown fixture function ("Waiting requests are seeded through the fixture").
- [ ] **Step 2:** Run → FAIL. Implement; `seedWaitingRequest` validates with Valibot (`projectId`, `requestId` 1..64 chars, `ask`/`whyNow` 1..500), stores the row, publishes `request.opened` with `{ requestId, kind: "question" }` through the app's `EventBus`; `resetFixture` clears the store. Set `LIVESPEC_NOTIFICATIONS_DESKTOP: "0"` in both configs.
- [ ] **Step 3:** `bun test tests/web/dev-fixture tests/repo/journeys.test.ts` → PASS. Commit `test(dev-fixture): seed waiting requests and silence desktop notifications`.

---

## Task 7: Technical checks (Playwright) — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Normal
**Blocked by:** Task 5, Task 6

**Files:** Create `tests/e2e/notifications.e2e.ts`; Modify `tests/e2e/request-count.e2e.ts`

- [ ] **Step 1:** Write `notifications.e2e.ts`. An init script replaces `window.Notification` with a recording class (static `permission` from a test-set value, `requestPermission` resolving `"granted"`, instances pushed to `window.__notes` with `title`, `body`, `tag`, and `onclick`). Seed a project and requests through the fixture remote. Tests: "Granted permission shows the notification" (permission `granted`, `seedWaitingRequest` → one note with the ask and why-now); "Clicking a browser notification opens the dialog" (call the note's `onclick` → `new URL(page.url()).searchParams.getAll("d")` ends with `request:<id>`, one more dialog on top); "Asking for permission" (permission `default`, click "Turn on notifications" → "Notifications on" and a later seeded request makes a note); "No permission, no feed" (permission `denied` and `default`: no request whose URL contains `newlyWaiting` is made, via `page.on("request")`); "No notification support" (delete `window.Notification` → no state text in the header); "No prefix at zero" (seed 1, title starts `(1) `; reset the fixture attention to 0 via `setAttention` → title without prefix); "Unknown project feed" (`callRemote` of `newlyWaiting` with `"bad id"` from the notifications remote module rejects with a 404 error).
- [ ] **Step 2:** In `request-count.e2e.ts` add "Waiting requests do not add calls": project screen with 1 then 10 seeded waiting requests → equal remote call counts.
- [ ] **Step 3:** `bun run test:e2e` → PASS. Commit `test(e2e): notifications technical checks`.

---

## Task 8: User journeys — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Normal
**Blocked by:** Task 5, Task 6

**Files:** Create `tests/journeys/notifications.journey.ts`; commit new `.e2e/cache/` entries

- [ ] **Step 1:** Confirm `expect(browser).toHaveTitle` exists in the installed e2e Army (`e2e` skill `references/writing-tests.md` lists it); then write the journeys of the matrix below. `beforeEach`: `app.open("/")`, `resetFixture`, `seedProject`, then `seedWaitingRequest` row `r-a` ("Which port should the limiter use?" / "The limiter needs an address"); tests that need two add `r-b` ("Approve the plan?" / "All units are green"). Each test opens the project with `app.open`, performs the user step with `agent.act` and checks with `expect`:
  - "Notification links / Opening a notification link opens the request dialog": `app.open("/projects/<id>?d=request:r-a")` (the notification's link, as the drafts deep-link journey opens links) → `expect(screen.getByRole("dialog")).toHaveCount(1)` and the dialog `toContainText("request")` and `toContainText("r-a")` (the shell's "Not found" dialog until #53 registers the kind); then `agent.act("Close the open dialog with its close control")` → `expect(screen.getByRole("dialog")).toHaveCount(0)` and the project name heading is visible.
  - "Notification permission control / Blocked by the browser": open the project; `agent.act("Click Specs in the project navigation")` → `expect(screen.getByText("Notifications blocked by the browser")).toBeVisible()` and `expect(screen.getByRole("button", "Turn on notifications")).toHaveCount(0)`.
  - "Tab title badge / Title carries the waiting count": seed `r-b`; open the project; `agent.act("Click Specs in the project navigation")` → `expect(browser).toHaveTitle(/^\(2\) /)`.
  - "Tab title badge / Page title is kept": open the project; `agent.act("Click the Settings link in the project header")` → `expect(browser).toHaveTitle("(1) Project settings")`.
- [ ] **Step 2:** `bun test tests/repo/journeys.test.ts` → PASS (titles exist in this change's delta specs).
- [ ] **Step 3:** Record: `bun run test:journeys --workers 1` with `E2E_MODEL_*` exported in the shell; fix goals per `e2e-army-testing` when one fails.
- [ ] **Step 4:** Replay: `bun run test:journeys:replay` → every journey replayed; review new `.e2e/cache/` entries for secrets.
- [ ] **Step 5:** Commit journeys and cache together `test(journeys): notification links, permission state and title badge`.

**Scenario ↔ journey matrix (user scenarios):**

| Scenario | Journey file |
|---|---|
| Notification links / Opening a notification link opens the request dialog | `notifications.journey.ts` |
| Notification permission control / Blocked by the browser | `notifications.journey.ts` |
| Tab title badge / Title carries the waiting count | `notifications.journey.ts` |
| Tab title badge / Page title is kept | `notifications.journey.ts` |

Every other new or modified scenario has no user actor (events, adapters, wiring, config) or needs a granted browser permission that e2e Army in Chrome headless shell cannot give (`Notification.permission` is `denied` there); those are covered in `bun test` or Playwright below.

---

## Task 9: Full gate — implements 9

**Covers:** 9.1
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3, Task 4, Task 5, Task 6, Task 7, Task 8

- [ ] **Step 1:** `bun run check` → all five steps pass.
- [ ] **Step 2:** `bun run test:e2e` and `bun run test:journeys:replay` → pass.
- [ ] **Step 3:** Manual smoke on macOS: run the dev server with `LIVESPEC_DEV_FIXTURE=1` and no tab on the project, call `seedWaitingRequest` from another page's console → the `livespec` dialog shows; `Open` opens `/projects/<id>?d=request:<id>`. Record the result in `apply.md`.

---

## Scenario → test

**notifications**
- Opened question notifies → `desktop-notifications.test.ts` "Opened question notifies"
- Revision after requested changes notifies again → `desktop-notifications.test.ts`
- Edit of a waiting request does not notify again → `desktop-notifications.test.ts`
- Edit after a restart does not notify → `desktop-notifications.test.ts`
- Finished work and passing CI never notify → `desktop-notifications.test.ts` + `newly-waiting-feed.test.ts` "Finished work and passing CI never notify"
- Requests waiting at start are not replayed → `desktop-notifications.test.ts`
- Back-to-back requests both notify → `desktop-notifications.test.ts`
- Link of a request → `link.test.ts`
- Opening a notification link opens the request dialog → journey `notifications.journey.ts`
- Open opens the dialog's link (macOS) → `desktop-notifier.test.ts`
- Later does nothing → `desktop-notifier.test.ts`
- Time-out does nothing → `desktop-notifier.test.ts`
- Request text cannot change the script → `desktop-notifier.test.ts`
- Open action opens the dialog's link (Linux) → `desktop-notifier.test.ts`
- Dismissed notification does nothing → `desktop-notifier.test.ts`
- Request text cannot add options → `desktop-notifier.test.ts`
- Missing tool is logged once → `desktop-notifier.test.ts`
- Failing osascript is logged once → `desktop-notifier.test.ts`
- Unsupported platform → `desktop-notifier.test.ts`
- No origin yet → `desktop-notifications.test.ts`
- Desktop notifications turned off → `compose.test.ts` "Desktop notifications off binds a silent notifier" + attention count assertion
- Open tab takes over → `desktop-notifications.test.ts`
- Closed tab hands back to the desktop → `desktop-notifications.test.ts`
- Raised problem notifies once → `desktop-notifications.test.ts`
- Cleared problem can notify again → `desktop-notifications.test.ts`
- Same key in two projects → `desktop-notifications.test.ts`
- Default feed is silent → `tests/web/composition/notifications.test.ts`
- Feed yields a newly waiting request → `newly-waiting-feed.test.ts`
- One read per event → `newly-waiting-feed.test.ts`
- Other projects' events are ignored by the feed → `newly-waiting-feed.test.ts`
- Aborted feed stops listening → `newly-waiting-feed.test.ts`
- Unknown project feed → `feed-project-id.test.ts` + `tests/e2e/notifications.e2e.ts` "Unknown project feed"
- Granted permission shows the notification → `tests/e2e/notifications.e2e.ts`
- Clicking a browser notification opens the dialog → `tests/e2e/notifications.e2e.ts`
- No permission, no feed → `tests/e2e/notifications.e2e.ts`
- Asking for permission → `tests/e2e/notifications.e2e.ts`
- Blocked by the browser → journey `notifications.journey.ts`
- No notification support → `tests/e2e/notifications.e2e.ts`
- Title carries the waiting count → journey `notifications.journey.ts`
- No prefix at zero → `tests/e2e/notifications.e2e.ts`
- Page title is kept → journey `notifications.journey.ts`

**composition-root** (Composition root)
- Default attention source reports nothing → `compose.test.ts`
- Attention source counts waiting requests → `tests/web/composition/notifications.test.ts`
- Desktop notifications off binds a silent notifier → `compose.test.ts`
- Desktop notification service stops on dispose → `tests/web/composition/notifications.test.ts`
- Container from AppConfig → `compose.test.ts` (new tokens resolve)
- Every other scenario of the requirement → unchanged existing tests in `tests/web/composition/`

**ui-shell-dialogs** (Waiting-for-you badge)
- Badge shows the count, Badge hidden at zero, Badge updates live, Other projects' events are ignored → existing `tests/web/shell/attention.service.test.ts` and `tests/e2e/shell.e2e.ts`
- Badge drops when a request stops waiting → `tests/web/shell/attention.service.test.ts`

**app-config**
- Defaults when nothing is configured → `packages/config/src/load.test.ts`
- Desktop notifications from each source → `packages/config/src/load.test.ts`
- The mapping is complete and unique → `packages/config/src/settings/service.test.ts`
- Every other scenario of the three requirements → unchanged existing tests in `packages/config/src/`

**user-journeys** (Seeding outside the agent)
- Waiting requests are seeded through the fixture → `tests/repo/journeys.test.ts`
- Seed does not operate the UI, Usage is seeded through the fixture, Settings data is seeded through the fixture → existing `tests/repo/journeys.test.ts`

---

## Task 10: Code review notes (iteration 2) — implements 10

**Covers:** 10.1, 10.2
**Difficulty:** Normal
**Blocked by:** Task 9

**Files:**
- Modify: `apps/web/src/lib/features/notifications/server/browser-feeds.ts`, `server/newly-waiting-feed.ts`, `remote/notifications.remote.ts`, `hooks/use-browser-notifications.svelte.ts`, `server/desktop-notifier.ts`, `server/request-notifier.ts`
- Create: `apps/web/src/lib/features/notifications/schemas/feed.schema.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/server/fixture-waiting.ts`
- Test: `tests/web/notifications/{browser-feeds,newly-waiting-feed,desktop-notifier,desktop-notifications,feed-project-id}.test.ts`, `tests/web/composition/compose.test.ts`, `tests/web/dev-fixture/fixture-waiting.test.ts`, `tests/e2e/notifications.e2e.ts`

- [ ] **Step 1 (W1):** Failing tests: `BrowserFeeds` — `add(p, "l1")` then `release("l1")` → `active(p)` false; the release function returned by `add` and `release(leaseId)` are idempotent together; two leases on `p`, releasing one keeps `active(p)` true. Playwright "Leaving the project screen hands back at once": granted stub, open `/projects/<id>`, wait for "Notifications on", navigate in-app to `/settings` (`navigateInApp`), then within 3 s the server reports no active feed for the project — expose that through the existing fixture remote as a dev-only command `feedActive({ projectId })` guarded by `requireFixtures()` (add it to the dev fixture remote; not a journey seed function).
- [ ] **Step 2:** Implement: `feedArgSchema` (Valibot, `projectId` and `leaseId` 1..64), `newlyWaiting = query.live(feedArgSchema, …)` passing `leaseId` to `newlyWaitingStream` (which calls `feeds.add(projectId, leaseId)`), `leaveNewlyWaiting = command(feedArgSchema, …)` calling `feeds.release(leaseId)` (malformed project id → 404 like the feed). The hook creates `leaseId = crypto.randomUUID()` per mount and project, passes `{ projectId, leaseId }`, and in the `$effect` cleanup calls `void leaveNewlyWaiting(args).catch(() => {})`. Mutations declare no refresh (`command` with no affected query; document why in one comment).
- [ ] **Step 3 (S1):** In `compose.test.ts` (or `tests/web/composition/notifications.test.ts`), one test "Desktop notifications turned off": `notifications.desktop: false`, origin set, a question opened → runner spy never called AND `AttentionSourceToken` count for the project is 1.
- [ ] **Step 4 (S2):** `desktop-notifier.ts`: a synchronous throw from `deps.open` is caught separately and logged once at `warn` as `"desktop notification link failed"` with `{ tool }`; test with an `open` that throws.
- [ ] **Step 5 (S3):** `request-notifier.ts` `reseed`: after a failed seed, re-seed with the rows read now minus the triggering request AND minus any row not present in the failed project's previous successful knowledge — concretely, mark as seen only rows whose `openedAt`… (no timestamp on `WaitingRequest`) → rule: re-seed marks as seen every current row except rows whose id appears in a request event queued for this project at or after the trigger; simplest: keep a per-project set `pendingIds` of request ids from `notifyNew` calls queued since the failure, and exclude them from the re-seed. Test: seed fails, two opens `A`, `B` queued back to back → both notify, an older waiting row is not replayed.
- [ ] **Step 6 (S4):** `fixture-waiting.ts` `add` replaces an existing row with the same `id` and `round`; test.
- [ ] **Step 7:** `bun run check`, `bun run test:e2e`, `bun run test:journeys:replay` (journey cache must still replay; re-record only if a journey goes stale). Commit per finding.
