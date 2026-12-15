## Design Summary

Tell the user when, and only when, an answer is needed (issue ttdua/livespec#60; design `10-user-and-web-ui.md` › Notifications and › 4. Notifications and chat carry the ask; `30-platform.md` §1b). Scope, out of scope and acceptance criteria come from the issue and are not reopened; the issue lists no open questions.

What the user meets:

- **Desktop notification** from the app itself, even with no tab open: on macOS through `osascript`, on Linux through `notify-send`. It shows the ask line and the why-now line. Its action opens the request dialog's deep link in the browser.
- **Tab badge**: while a project tab is open, the tab title carries the number of requests waiting for the user, as `(n) <title>`; no prefix at 0.
- **Browser notification** while a tab of the project is open: ask and why-now; clicking it focuses the tab and opens the request dialog.
- **What notifies**: a request that starts waiting for the user (opened, or revised back to waiting) and a blocking system problem. Finished work, finished workers, passing CI and any other event never notify.

Facts found in the repository that shape the design:

- Requests (#23) already publish `request.opened`, `request.revised`, `request.answered`, `request.withdrawn`, and `listWaiting` returns the ask and why-now of each open request (`openspec/specs/requests/spec.md` › Lists for the UI).
- The shell's `waitingForYou` `query.live` reads the `AttentionSource` port (`openspec/specs/ui-shell-dialogs/spec.md` › Waiting-for-you badge), but the composition root binds an attention source that reports 0 for every project (`openspec/specs/composition-root/spec.md`, scenario "Default attention source reports nothing"). This change binds a real one over the requests service, which **alters** that composition-root requirement and scenario.
- Blocking system problems have no domain event today: they exist only as the derived `system-problem` status reason fed by bound `StatusSignalSource`s, and none is bound by default (`openspec/specs/change-lifecycle/spec.md` › status reasons). This change defines the port it needs and an in-memory fake; the changes that detect each problem plug into it later.
- The `request` dialog kind belongs to `ui-review-shaping-define` #53 (and #54, #55), not merged yet. Deep links use the shell's existing format (`openspec/specs/ui-shell-dialogs/spec.md` › Deep links), so until a `request` kind is registered the link opens the shell's "Not found" dialog naming `request` and the id.
- `osascript display notification` cannot open a URL when clicked (it opens Script Editor), so on macOS the desktop notification is an `osascript` `display dialog` with `Later` and `Open` buttons that gives up after a timeout.

## Alternatives Considered

### Alternative A: macOS banner through `display notification`
- **Approach**: plain `osascript display notification` banner on macOS.
- **Pros**: the native, unobtrusive banner.
- **Cons**: clicking it cannot open the dialog, so the acceptance criterion "clicking a notification opens the right dialog" fails on macOS.
- **Why not chosen**: breaks an acceptance criterion.

### Alternative B: `terminal-notifier` on macOS
- **Approach**: banner through `terminal-notifier -open <url>`.
- **Pros**: native banner and a working click.
- **Cons**: a new external tool the user must install; outside the approved `osascript` scope.
- **Why not chosen**: adds a dependency the issue did not approve.

### Alternative C: browser notifications only
- **Approach**: no server-side desktop notifications; rely on the open tab.
- **Pros**: one channel, simplest.
- **Cons**: nothing reaches the user with no tab open.
- **Why not chosen**: the design requires notifications "even with no tab open".

## Agreed Approach

On macOS the desktop notification is an `osascript` `display dialog` showing the ask and why-now with `Later` and `Open` buttons and an automatic timeout; `Open` opens the deep link. On Linux it is `notify-send` with an `Open` action that opens the deep link. Both stay within the approved tools and make the click work on both platforms. Approved by the user over A, B and C.

## Key Decisions

1. **Triggers**: only a request that starts waiting for the user (`request.opened`, or `request.revised` making it wait again) and a blocking system problem notify. Nothing else is subscribed, so finished work and passing CI cannot notify.
2. **No double notification**: while a tab of the project is open, a waiting request notifies through the browser only and the server skips its desktop notification. Blocking system problems notify on the desktop only (the browser feed carries requests, as the issue defines).
3. **Click target**: a request opens `/projects/<projectId>?d=request:<requestId>`; a system problem opens the deep link its source names (for a change, `?d=change:<changeId>`).
4. **Tab badge**: `(n) ` prefix on the document title, from the shell's `waitingForYou`, hidden at 0.
5. **Real attention source**: the waiting count comes from the requests service instead of the default that reports 0 (alters the composition-root requirement).
6. **System problems**: a new port with an in-memory fake owned by this change; default binding reports no problems until the owning changes provide sources.
7. **Config**: desktop notifications can be turned off in `AppConfig` (on by default); the journeys' dev server turns them off so no real OS popups appear during recording.
8. **Journeys**: one journey per user scenario. Since the agent cannot click an OS notification, the "click opens the right dialog" journey opens the notification's deep link; the browser `onclick` wiring is checked in Playwright with a stubbed `Notification`.

## Open Questions

None.
