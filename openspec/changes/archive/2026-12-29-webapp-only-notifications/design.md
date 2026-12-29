## Context

See `brainstorm.md` for the approach and `proposal.md` for the scope. The `notifications` feature holds two things today: the channels outside the page, and the waiting count that the tab title and the badge use. Only the first part goes away.

```text
RequestsService.listWaiting -> WaitingRequests -> AttentionSource -> badge, tab title   (stays)
                                      |-> newlyWaiting feed -> browser notification      (removed)
                                      '-> desktop service -> osascript / notify-send     (removed)
```

## Goals / Non-Goals

**Goals:** no code path can open a window or a notification outside the page; no code is left that served only those channels.

**Non-Goals:** renaming the `notifications` feature or capability; changing how the count is read or refreshed.

## Decisions

1. **Remove, do not switch off.** A disabled notifier could be enabled again by a test that composes the app, which is how the dialogs came to appear in `task test`.
2. **`WaitingRequest` keeps only `id`.** `round`, `ask` and `whyNow` were read by the two channels only. The count needs the list, and the dev fixture merges rows by `id`. The fixture's seed input loses the same fields.
3. **`WaitingRequests` stays a port.** The dev fixture decorates it, and `waitingAttention` counts it.
4. **The setting disappears from the config types.** The TOML reader and the environment reader read only known fields, so a leftover value cannot fail a start, not even an invalid one. `Section` loses `notifications`, so the settings view and write lose `desktop` without further code.
5. **The guard reads source text, not types.** A repository test with a list of patterns is the form the other guards in `tests/repo` use. It removes comments with `scanSource`, because the simple `stripComments` also cuts code after a glob string such as `"**/*.ts"`. It covers tests too, because the dialogs came from tests. `scripts/design` is outside its scope: it holds the text of the first breakdown.
6. **Recordings.** Removing the header text changes the end state that some recordings of other tests hold. Those entries are recorded again; entries of removed tests are deleted. No recording is edited by hand.
7. **Checks, not journeys.** The two new page scenarios describe a state of the page, not an action of the user, so they are technical checks, as `user-journeys` separates them.
8. **History stays.** `03-change-breakdown.*`, `04-change-briefs.md` and `scripts/design/briefs.ts` record the first breakdown and are not changed.

## Risks / Trade-offs

- [The user misses a request while no tab is open] → accepted by the owner; the count is right as soon as the app is opened.
- [A recording outside the known list goes stale] → both browser groups are replayed strictly before the change is finished.
- [Recording needs a model and Chrome headless shell 159.0.8154.59] → both exist on the owner's machine; without them the task stops and reports instead of skipping the browser tests.
- [The unit tests open dialogs until the desktop service is gone] → group 1 removes it first.
