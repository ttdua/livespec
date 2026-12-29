## Why

On macOS every waiting request opens a native modal dialog outside the web app, and the tests open the same dialogs: one unit test run opened 51. The owner wants all interaction inside the web app. Browser notifications are banners outside the page too. Removing both leaves one place that asks for attention and removes a feed, a permission control and two platform adapters that exist only for them.

## What Changes

**Attention for a waiting request**
- From: an `osascript` dialog or `notify-send` when no tab is open, a browser notification when one is.
- To: the waiting count in the tab title and the waiting-for-you badge, both live, as today.
- Reason: owner decision of 2026-12-28 (ttdua/livespec#453).
- Impact: a user with no tab open learns about a waiting request only when opening the app.

**Setting `notifications.desktop`** (**BREAKING**)
- From: a setting in `config.toml`, in `LIVESPEC_NOTIFICATIONS_DESKTOP` and in the settings fields as `desktop`.
- To: removed. A leftover value in the file or the environment is ignored, whatever it holds.
- Impact: no user action needed.

**Project header**
- From: "Turn on notifications", "Notifications on" or "Notifications blocked by the browser".
- To: nothing.

**Guard**
- New: a repository test refuses native and browser notification calls in application, package and test code.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `notifications`: every requirement about desktop and browser notifications, their links, the newly-waiting feed, blocking system problems and the permission control is removed. "Tab title badge" stays unchanged. New requirements: "Attention stays in the web app" and "Notification call guard".
- `app-config`: `AppConfig` has no `notifications` section and the settings fields have no `desktop`. "Setting rules" is replaced by "Setting value rules", which drops the scenario "Desktop notifications from each source" and adds "Removed notification setting is ignored".
- `ui-request-frame`: "Request dialog" speaks of deep links instead of notification links; no scenario changes.
- `composition-root`: the wiring binds the waiting requests adapter only. "Composition root" is replaced by "App container composition", which drops the scenarios "Desktop notifications off binds a silent notifier" and "Desktop notification service stops on dispose". The requirement that names "Composition root" now names the new one. Both replacements get a new name because OpenSpec refuses to drop a scenario from a requirement that keeps its name.

## Impact

- `apps/web`: the `notifications` feature, the composition root, the project layout and header, the dev fixture.
- `packages/config`: one section and one field fewer.
- Tests: unit tests, browser checks and journeys of the removed behaviour, and the recordings whose end state shows the header text.
- Design documents: `01-workflow.md`, `10-user-and-web-ui.md`, `20-agents.md`, `30-platform.md`.
- No database change and no new dependency. Deep links to a request keep working; `ui-shell-dialogs` and `ui-request-frame` specify them.
