## Why

The workflow follows "least attention": the user is asked only when an answer is needed, but today nothing tells them so. The waiting-for-you badge always reads 0 (the composition root binds an attention source that reports nothing) and no notification exists, so a gate or question waits unseen. Requests (#23), the daemon (#16) and user journeys (#120) are merged, so the signals and the delivery paths now exist.

## What Changes

- New `notifications` capability: desktop notifications from the server (macOS `osascript` dialog with `Later`/`Open`, Linux `notify-send` with an `Open` action) for requests that start waiting for the user and for blocking system problems; browser notifications while a tab of the project is open and permission is granted; a `(n)` tab-title badge; every notification carries the ask and why-now line and opens the request dialog's deep link.
- Finished work, finished workers, passing CI and every other event never notify.
- A `SystemProblemFeed` port with an in-memory fake and a default that reports no problems; changes that detect problems plug into it later.
- A per-project `query.live` that yields newly waiting requests (id, ask, why-now), used only while browser notifications are allowed.
- One e2e Army journey per user scenario, with the recorded cache.

**Waiting count**
- From: the composition root binds an attention source that reports 0; the badge updates on `request.opened` and `request.answered` only.
- To: the attention source counts the project's waiting requests through the requests service; the badge also updates on `request.revised`, `request.changes-requested` and `request.withdrawn`.
- Reason: notifications and the tab badge need the real count, and those events change it.
- Impact: non-breaking; the dev fixture keeps its own attention source.

**Desktop notification setting**
- From: `AppConfig` has no notification setting.
- To: a `[notifications] desktop` boolean (default true, `LIVESPEC_NOTIFICATIONS_DESKTOP`), with settings field `desktop`.
- Reason: users can turn OS popups off; the journey and Playwright dev servers turn them off.
- Impact: non-breaking; the settings view lists one more field.

## Capabilities

### New Capabilities
- `notifications`: which events notify, desktop notifications on macOS and Linux, browser notifications and their permission, the tab-title badge, the newly-waiting live feed, notification deep links, and the system-problem port.

### Modified Capabilities
- `ui-shell-dialogs`: the Waiting-for-you badge requirement also refreshes on `request.revised`, `request.changes-requested` and `request.withdrawn`.
- `composition-root`: binds the requests-backed attention source instead of one that reports 0, the desktop notifier, the system-problem feed and the notification lifecycle.
- `app-config`: the `notifications` section with the `desktop` setting, its rule and its settings field name.
- `user-journeys`: the seed helper also allows `seedWaitingRequest`, which stores waiting requests for journeys.

## Impact

- `apps/web/src/lib/features/notifications/` (new feature: domain, server, remote, hooks, components), `apps/web/src/lib/features/shell/` (live badge events), project layout (tab title, permission control).
- `apps/web/src/lib/server/composition/` (wiring, tokens, app-start step), `apps/web/src/lib/server/daemon/` reuse of the detached spawner.
- `packages/config` (new section, field, default, rule).
- `e2e.config.ts`, `playwright.config.ts` (desktop notifications off), `tests/journeys/` (new journeys, seed helpers), `tests/e2e/` (technical checks), `.e2e/cache/`.
- No new dependency; uses `osascript`, `notify-send` and `xdg-open`/`open` when present.
