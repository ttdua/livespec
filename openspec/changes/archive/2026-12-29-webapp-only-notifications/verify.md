# Verification Report

**Change**: `webapp-only-notifications`
**Verified at**: `2026-12-28 16:19`
**Iteration**: `2`
**Verifier**: `superspec.verifier` (requirement, scenario, design and contract evidence, read-only) and the parent session (all test runs, validation, a script check of the scenario names, the search for native calls and the guard probes). The verifier worked in iteration 1. Iteration 2 changed only `tests/repo/notification-guard.test.ts` and the new `tests/repo/comment-ranges.ts` outside `openspec/`, so its other evidence stands; the parent checked again by script that every cited file and line exists, and ran every command again

Path shorthand: `C/` = `apps/web/src/lib/server/composition/`, `F/` = `apps/web/src/lib/features/`, `P/` = `packages/config/`, `WC/` = `tests/web/composition/`, `G` = `tests/repo/notification-guard.test.ts`, `N` = `tests/e2e/notifications.check.ts`.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
$ openspec validate webapp-only-notifications        (exit 0)
Change 'webapp-only-notifications' is valid
[WARNING] composition-root/spec.md: ADDED "App container composition": Requirement text is very long (>500 characters).
```

With `--strict` the same warning makes the command exit 1. The text is the living "Composition root" requirement without the notification services, so its length is not new.

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 14 ticked, 0 open. The verifier found the work of each task in the code or in git; the red run of 1.1 cannot be shown from git.

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence
- [x] REMOVED: the baseline behaviour is gone
- [x] RENAMED: not applicable, none

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Attention stays in the web app | ADDED | Pass | `F/notifications/server/attention.ts:5-13`; `F/shell/components/ProjectHeader.svelte:10,15-17` |
| Notification call guard | ADDED | Pass | `G:6-31,90-103`; `tests/repo/comment-ranges.ts:84-88` |
| Setting value rules | ADDED | Pass | `P/src/fields.ts`; `P/tests/load.test.ts:98-143` |
| App container composition | ADDED | Pass | `C/compose.ts:182`; `C/wire.ts:890`; `C/wire-notifications.ts:19-38` |
| AppConfig value | MODIFIED | Pass | `P/src/app-config.ts:5-18,26`; `P/src/load.ts:38` |
| Settings field names | MODIFIED | Pass | `P/src/fields.ts:33-45,83-88` |
| Request Input effect wiring | MODIFIED | Pass | `C/wire-requests.ts:66`; `C/requests-adapters.ts:107` (only the named requirement changed) |
| Request dialog | MODIFIED | Pass | `F/requests/kinds.ts:6-8` (only "deep links" changed) |
| Only answers needed notify; Nothing else notifies | REMOVED | Pass | `desktop-notifications.ts`, `request-notifier.ts`, `newly-waiting-feed.ts` deleted |
| Notification links | REMOVED | Pass | `domain/link.ts` deleted, `notificationLink` not found |
| Desktop notifications on macOS; on Linux; fail quietly | REMOVED | Pass | `desktop-notifier.ts`, `command-runner.ts`, `domain/escape.ts` deleted |
| No double notification with an open tab | REMOVED | Pass | `browser-feeds.ts` deleted |
| Blocking system problems | REMOVED | Pass | `system-problems.ts`, `problem-notifier.ts` deleted |
| Newly-waiting live feed | REMOVED | Pass | `newly-waiting-feed.ts`, `remote/notifications.remote.ts`, `schemas/feed.schema.ts` deleted |
| Browser notifications; Notification permission control | REMOVED | Pass | both hooks and `NotificationsToggle.svelte` deleted |
| Setting rules | REMOVED | Pass | replaced by "Setting value rules": 7 scenarios to 7, one swapped |
| Composition root | REMOVED | Pass | replaced by "App container composition": 73 scenarios to 71, only the two desktop ones dropped |

A search of `apps/web/src`, `packages`, `crates`, `tests` and `e2e` for `osascript`, `notify-send`, `Notification` and `showNotification` finds, outside the guard, only the `Incoming` enum of `crates/pi-acp`. The verifier compared the old and new text of every replaced or modified requirement and found only the intended removals.

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test commands were run fresh in this step, on `e59c1763`, the last commit that changes code

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | unit tests 13312 pass, 4 skip, 0 fail; lint, Rust, Go and web build pass |
| `task test:os` | 0 | 35 pass, 2 skip, 0 fail |
| `task e2e:technical:replay` | 0 | 330 of 330 tests, 419 recordings replayed |
| `task e2e:journeys:replay` | 0 | 304 of 304 tests, 405 recordings replayed |

The delta specs hold 94 scenarios. A script found the words of 93 names in the test sources, ignoring case; the last one is mapped by hand below.

New in this change; the verifier read these tests against their THEN clauses:

| Scenario | Test | Clauses |
|---|---|---|
| Waiting request is shown in the page | `N:12` | title and header asserted; "without a reload" follows from the test not navigating, see S1 |
| Header offers no notification control | `N:22` | asserted |
| Repository holds no notification call | `G:90` | asserted |
| Notification call is refused | `G:34` | asserted |
| Similar words are accepted | `G:68` | asserted |
| Removed notification setting is ignored | `P/tests/load.test.ts:132` | asserted |

Carried over; mapped by title, their bodies were not read again:

| Scenarios | Tests |
|---|---|
| App container composition | `WC/{compose,wire,notifications,sessions,requests,effects,units,reviews,doc-items}.test.ts`, `tests/web/dev-fixture/{fixture-provider,fixture-effects}.test.ts`, same names; "Bundled pack is installed and resolvable" is `WC/wire.test.ts` "workflow packs: bundled pack, guard and pack skills" |
| Answer survives a stop right after its commit | `WC/requests.test.ts:300` |
| Setting value rules, AppConfig value | `P/tests/load.test.ts`, same names |
| The mapping is complete and unique | `P/tests/settings/service.test.ts:31` |
| Request opens from the chat; Waiting row opens the request | `tests/journeys/request-read.journey.ts:40,49` |
| Unknown request | `tests/e2e/requests-render.check.ts:32` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Entry | Result |
|---|---|
| Decisions 1 to 5, 7, 8 | matched |
| Decision 6, recordings | matched: 5 deleted, 16 recorded again; no recording of a removed test and none of the three header texts is left. That no recording was edited by hand is **not verified**: git cannot show it |
| `WaitingRequest` | matched, `F/notifications/server/ports.ts` |
| `NotificationAdapters`, with the deviation (no `waitingRequests`) | matched, `C/wire-notifications.ts:11-16`, `C/compose.ts` |
| `composeApp` deps | matched, no `runCommand` |
| `AppConfig`; `Section`, `SECTIONS`; `SettingField` | matched, `P/src/app-config.ts`, `P/src/fields.ts:33-47` |
| `[notifications] desktop`, `LIVESPEC_NOTIFICATIONS_DESKTOP` | matched, `P/tests/load.test.ts:132` |
| `seedWaitingRequest` | matched, `F/dev-fixture/schemas/seed.ts` |
| `newlyWaiting`, `leaveNewlyWaiting`, `feedActive` | matched, removed |
| `notificationCalls`, with the deviation (takes the path) | matched, `G:28` |

**Drift warnings** (non-blocking): none.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty after the test runs)

**Commit range**: `7b6bf216..e59c1763` (17 commits); `19167134` changes only apply.md

---

## Issues

**CRITICAL**: none

**WARNING**: none

**Resolved in iteration 2**: W1 of the first verification, the guard could miss a call because it read Svelte and Rust as TypeScript. Comments are now found with the Svelte compiler and with Rust rules (`tests/repo/comment-ranges.ts`). Both probes of W1 are cases of "Notification call is refused", and a component that does not parse fails the test. The parent also probed raw strings, char literals, nested block comments, byte and C strings and comment marks in attributes: only the real comments were found.

**SUGGESTION**

- **S1.** `N:12-20` does not assert "without a reload" itself. Recommendation: set a marker on `window` before the seed and expect it afterwards.
- **S2.** The guard refuses the plain word `Notification` in strings and markup, which is stricter than the requirement. Recommendation: leave it until it gets in the way.
- **S4.** `tests/repo/comment-ranges.ts:23-25,59-69` copies the Rust rules of `scripts/lint/rust-attributes.ts`. Recommendation: export and share them at the next change of that script.
- **S3.** `docs/design/workbench/00-overview.md:102` lists "notifications" among the parts of the web app. Recommendation: leave it as the capability name, or write "waiting count".

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: one point is not verified (that no recording was edited by hand, which git cannot show), and four suggestions stay open
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**: `/opsx-continue` in this worktree creates the finalize artifact, then `/opsx-archive`.
