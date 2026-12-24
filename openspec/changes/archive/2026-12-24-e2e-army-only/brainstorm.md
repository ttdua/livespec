## Design Summary

livespec keeps one browser test runner: e2e Army. The Playwright suite in `tests/e2e` moves to it, then everything the repository owns for Playwright is removed. Issue #326 (Playwright runs leave data directories in the temp folder) is resolved by removing the config that creates them, and the remaining runner must not leave directories there either.

**Why:** two runners mean two configs, two CI jobs, two sets of helpers and two data directory schemes. #326 is one cost of that. The e2e Army beta adds the two abilities the technical checks lacked: recording requests across tabs, and a second isolated browser session.

**Goals**

- Upgrade `e2e` to `0.27.0-beta.0` and `@e2e-dev/web` to `0.18.0-beta.0`, pinned exactly.
- Keep the 83 journeys passing on the new version.
- Move every Playwright check, with no loss of what it asserts.
- Perform user actions with `agent.act`; use the native API only where the agent cannot do the step.
- Remove `@playwright/test`, `playwright.config.ts`, its task, CI job, port variable, helpers, repository tests and documentation.
- Leave no data directory in the system temp folder, whether a run passes, fails or is interrupted.

**Non-goals**

- Changing application behaviour. A product bug found on the way gets its own issue.
- Removing `playwright-core`: `@e2e-dev/web` depends on it.
- Editing the `playwright-cli` skill on the owner's machine, the bundled agent skills that mention Playwright, or archived changes.

**Failure would be:** dropping a check because it is hard to move, or replacing `agent.act` with native calls for convenience.

### Two groups of tests, one runner

| Group | Covers | Titles |
|---|---|---|
| Journeys (`tests/journeys`) | Scenarios whose actor is the user | `<Requirement> / <Scenario>`, unchanged |
| Technical checks (`tests/e2e`) | Request counts, live streams, races, refused requests, secrets, the built binary | Free |

Each group has its own task, CI job and data directory, so both can run side by side and in parallel worktrees.

### Agent first

Both groups perform user actions with `agent.act` and check results with `expect`. A native action is allowed only when one of these holds:

1. **It cannot be replayed.** The step changes no visible control or route, so the runner never saves it and strict replay fails.
2. **The agent cannot perform it.** The check needs something no user goal expresses: an action at an exact moment inside a race, an exact scroll offset, or a swallowed browser event.

"Faster", "cheaper" and "more deterministic" are not reasons. Each exception is listed in one file with its test, action and reason, and a repository test fails on an unlisted native action or a stale entry. An entry for reason 1 is added only after a recording attempt has shown it.

These are not user actions, so the rule does not cover them: opening a page, seeding through the dev fixture, reading the page, observing or intercepting requests, controlling the clock, and starting a second session.

### Overlapping checks

Some checks in `dialogs`, `drafts`, `deep-links` and `shell` look covered by journeys. One is deleted only when a journey already asserts everything it asserts. The change records a table that maps every current Playwright test to its new test or to the journey that covers it.

### Order

1. Upgrade the runner and record the journeys again.
2. Move the technical checks, group by group.
3. Remove Playwright only when every check has a passing replacement.

If the beta cannot support a check, work stops and the owner decides. The check is not dropped.

## Alternatives Considered

### Alternative A: Fix #326 inside Playwright
- **Approach**: Give Playwright a data directory in the worktree and reset it before each run.
- **Pros**: Very small; no beta dependency; no new recordings.
- **Cons**: Keeps two runners.
- **Why not chosen**: The owner wants a single runner now.

### Alternative B: One runner, native actions for technical checks
- **Approach**: Move the checks and keep their direct clicks and typing.
- **Pros**: Closest to the current code; no model needed to record them.
- **Cons**: Two rules for how a test acts on the screen; tests stay tied to page structure.
- **Why not chosen**: The owner decided that `agent.act` comes first.

### Alternative C: One runner, agent first
- **Approach**: The design above.
- **Pros**: One runner and one rule; exceptions are visible and reviewed.
- **Cons**: More recordings to make and maintain; relies on a beta version.

## Agreed Approach

Alternative C. The owner chose to upgrade to the beta and move everything at once, and then to prefer `agent.act`, using the native API only when the agent cannot do the step.

**Accepted costs**

- `0.27.0` uses a new cache key, so all 221 committed recordings must be made again with a model.
- The beta API may change before the stable release. The versions stay pinned, and moving to stable is a follow-up.
- `e2e-ok` gates the `pi-acp` release, so a beta defect can block that release.

## Key Decisions

Specified requirements this change alters:

| Capability | Requirement | Change |
|---|---|---|
| `user-journeys` | Journeys cover user scenarios | Drops "The Playwright suite in `tests/e2e` SHALL stay"; technical checks run with e2e Army |
| `user-journeys` | Journey runner configuration | New versions, two test groups, the new way to declare the app |
| `user-journeys` | CI replay gate | The browser install is no longer shared with a `playwright` job |
| `ci-pipeline` | Grouped task names; E2E after merge | The technical checks' task and job replace the `playwright` ones; `e2e-ok` needs both groups |
| `repo-scaffold` | Strict TypeScript | Drops `playwright.config.ts` |
| `repo-scaffold` | Playwright test server port; Test server ports documented | Removed: every run picks a free port |

New behaviour to specify: the agent-first rule with its exception list, and test data that stays in the worktree and starts empty on each run.

Rules that stay as they are: journey titles and one journey per scenario; no `agent.assert`, `agent.waitFor` or `agent.extract`; the model runs only locally; CI replays committed recordings without a model; seeding goes through the dev fixture only.

## Open Questions

None for the owner. To be settled by running the beta early in the work: whether our Chrome headless shell provider still works now that the runner drives Chromium directly.
