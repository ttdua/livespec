# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `notifications`
**Iteration**: `1`
**Applied at**: `2026-12-15 11:45`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review by `superspec.task-reviewer` with the code-reviewer brief)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.notifications`
- **Worktree branch**: `notifications`
- **Feature branch**: `change/notifications`
- **Base branch**: `main`

---

## Commits

- **Range**: `bd3066f4..HEAD` (`bd3066f4` is the step 0 artifacts commit on `change/notifications`; HEAD is this receipt's commit)
- **Count**: `27` before this receipt, plus the receipt commit

---

## Tasks

- **Completed**: `24 of 24` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

Fresh validation at `4a933fff`: `bun run check` (5916 pass, 0 fail; typecheck, lint, format, build OK) was run at `ce8545d5`; after the final fix wave, the fixer ran unit tests (574 pass), typecheck, lint, format, `bun run test:e2e` (113 passed) and `bun run test:journeys:replay` (105 passed, 139 replayed). macOS smoke: the real `osascript` script with `--` and an ask starting with `-e` shows the dialog; the give-up path prints `button returned:, gave up:true`. Not exercised: a human clicking `Open`, Linux `notify-send` against real daemons.

---

## Contract deviations

- macOS notifier argv: `["-e", SCRIPT, "--", ask, body]` instead of `["-e", SCRIPT, ask, body]`. `osascript` parses a leading-`-` argument as an option (verified on macOS); `--` keeps request text in argv.
- `DesktopNotificationsToken` value: `{ ready: Promise<void>; stop(): void }` instead of `{ stop(): void }`. DI singleton factories are sync while `startDesktopNotifications` is async.
- `NotificationPermission` context (`getNotificationPermission` / `setNotificationPermission`) added. The toggle and the feed hook must share one permission state (task review).
- `WaitingBadge` props: `{ count: number }` instead of `{ projectId }`. One `useWaitingForYou` per header, shared with the title badge.
- Internal additions: `createBrowserFeeds()`, `waitingKey`, exported `SCRIPT`, `requestNotifier` / `problemNotifier` units, `parseFeedProjectId` returns `ProjectId | undefined` (kit-free).
- Dev fixture: `attention` and `waitingRequests` adapters are bound only with `LIVESPEC_DEV_FIXTURE=1` (final review), so a plain `bun run dev` uses the real requests-backed sources.
- Test ruling: `tests/web/telemetry/remote-trace.test.ts` no longer asserts that the project id is absent from every span; it asserts it is absent from the remote-layer spans and logs. The `requests.listWaiting` domain span carries the id by design (requests "Requests are stored and traced"; observability "Remote call spans").

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `bd3066f4..ae3ca5f7` | approve | n/a |
| 2 | sequential | `c2c954ab..de44138c` | approve after 2 fix rounds | n/a |
| 3 | sequential | `d8c295bc..a3aa1e60` | approve (controller review, 12-line diff) | n/a |
| 4 | sequential | `277a4273..687a8ba4` | approve after 1 fix round | n/a |
| 5 | sequential | `faa8ebb4..008b0735` | approve after 1 fix round | n/a |
| 6 | sequential | `8739b2b6..347c8607` | approve | n/a |
| 7 | sequential | `b6d3826f..32913c42` | approve after 1 fix round | n/a |
| 8 | sequential | `45f123ad..bb7991eb` | approve after 1 fix round | n/a |
| 9 | sequential | `0bb6edda..4540ed22` | gate green | n/a |
| final review | sequential | `ce8545d5..4a933fff` | with fixes → fix wave approved | n/a |

---

## Next step

Run `/opsx-verify`.
