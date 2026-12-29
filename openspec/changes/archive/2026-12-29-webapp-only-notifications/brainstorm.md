## Design Summary

livespec asks for the user's attention only inside the web app (issue ttdua/livespec#453, owner decision of 2026-12-28).

**Why.** On macOS a waiting request opens a native modal dialog (`osascript display dialog`) that stays for up to 120 seconds. The owner never wanted interaction outside the web app. The tests open the same dialogs: one `task test:unit` run opened 51 of them, 46 from `tests/web/dev-fixture/timeline-seed.test.ts` and 5 from `pools-seed.test.ts`.

**What the user meets afterwards**

| Today | After |
|---|---|
| Native dialog on macOS, `notify-send` on Linux | nothing |
| Browser notification while a tab is open | nothing |
| "Turn on notifications" in the project header | nothing |
| `(2) ` in the tab title and the waiting-for-you badge | unchanged, still live |
| Request dialog and its deep link `?d=request:<id>` | unchanged |

**Goal.** No production or test path can open a window or a notification outside the page.

**Non-goals.** A new in-app notification centre, sounds, or any change to the board, the chat or the request dialogs.

**Known effect.** With no tab open, the user learns about a waiting request only when opening the app.

Facts found in the repository:

- The waiting count comes from `WaitingRequests` and `waitingAttention` in the `notifications` feature. The tab title and the badge need only these, not the newly-waiting feed.
- The newly-waiting feed, its leases and `BrowserFeeds` exist only to choose between browser and desktop notifications.
- `SystemProblemFeed` has no production source: the default feed is silent. Its only consumer is the desktop notifier.
- `config.toml` ignores unknown keys, so a file that still holds `[notifications] desktop` keeps loading.
- `openBrowser` stays: the daemon uses it to open the app at start.

## Alternatives Considered

### Alternative A: Off by default
- **Approach**: keep the code and set `notifications.desktop` to false.
- **Pros**: smallest diff; a user can turn it on.
- **Cons**: keeps the dialogs, two platforms, a feed with leases and a setting that the owner does not want; a test can turn it on again by accident.
- **Why not chosen**: hides the behaviour instead of removing it.

### Alternative B: Remove the native channel, keep browser notifications
- **Approach**: delete `osascript` and `notify-send` only.
- **Pros**: the user still hears about a request while working in another window.
- **Cons**: a browser notification is also a banner outside the page; keeps the feed, the leases and the permission control.
- **Why not chosen**: the owner asked for the web app only and accepted the proposal to remove both.

### Alternative C: Remove both channels
- **Approach**: delete the desktop service, the browser notifications, the feed, the permission control and the setting. Keep the waiting count.
- **Pros**: one place for attention; less code, no platform differences, no race between two channels (#376 disappears).
- **Cons**: nothing reaches a user who has no tab open.

## Agreed Approach

Alternative C. It is the only one that makes the rule true for every code path, and it removes the cause of the dialogs in the tests instead of silencing single tests.

## Key Decisions

1. **Removed:** the desktop notifiers and their command runner, the request and problem notifiers, `SystemProblemFeed`, `BrowserFeeds`, the `newlyWaiting` and `leaveNewlyWaiting` remote functions, the permission control, the browser notification hook and the notification link.
2. **Kept:** the waiting requests source, the attention count and the tab title badge.
3. **Setting:** `notifications.desktop` and `LIVESPEC_NOTIFICATIONS_DESKTOP` are removed. A leftover value is ignored without an error.
4. **Specs:** `notifications` keeps only the tab title badge and gains one requirement: attention stays inside the web app. `app-config` and `composition-root` lose the setting and the service. Deep links stay specified in `ui-shell-dialogs`.
5. **Guard:** a repository test refuses `osascript`, `notify-send` and `new Notification` in production code, so the behaviour cannot return unnoticed.
6. **Browser tests:** the checks and journeys of the removed behaviour go away with their recordings and their `native-actions.json` entries. The tab title journeys stay.
7. **Design documents:** the notification sections of the workbench design are changed to the new rule.

## Open Questions

None.
