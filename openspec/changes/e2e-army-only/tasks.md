Counts in parentheses are `test(` declarations in the current Playwright files; together they are 172.

## 1. Upgrade the runner and the journeys

Blocked by: none

- [x] 1.1 Update the repository tests for the new versions, the `journeys` target, the run directory and the temp folder; see them fail
- [x] 1.2 Upgrade `e2e` and `@e2e-dev/web`; declare the `journeys` target and its app service
- [x] 1.3 Add the run directory and runner tasks; point the journey tasks and the `journeys` CI artifact at them
- [x] 1.4 Move all journeys and their seed helper to the new API
- [x] 1.5 Record all journeys again and replay them strictly without a model

## 2. Technical target, helpers and the native action guard

Blocked by: 1

- [x] 2.1 Add the native action scan and list, with tests, and list the native calls of the journeys
- [x] 2.2 Add the `technical` target, its app service and its replay and record tasks
- [x] 2.3 Add the new helpers under `tests/e2e/support/`
- [x] 2.4 Move the late listener, quiet window and hardcoded origin guards to the new API
- [x] 2.5 Move `theme` (2) as the first check, and start `migration.md`
- [x] 2.6 Prove both groups run side by side and leave an empty `TMPDIR` when they pass, fail and are killed

## 3. Move dialogs, drafts, deep links, shell and live checks

Blocked by: 2

- [ ] 3.1 Compare `dialogs` (14), `drafts` (6), `deep-links` (6) and `shell` (6) with the journeys, assertion by assertion, in `migration.md`
- [ ] 3.2 Move the checks no journey fully covers, and `live` (14)
- [ ] 3.3 Record, replay, and list the native actions that remain

## 4. Move board, specs, usage and request count checks

Blocked by: 2

- [ ] 4.1 Move `board-actions` (5), `board-live` (6), `board-request-count` (1) and `request-count` (2)
- [ ] 4.2 Move `specs-live` (3), `specs-request-count` (4), `specs-states` (2), `usage` (5) and `usage-request-count` (2)
- [ ] 4.3 Record, replay, and list the native actions that remain

## 5. Move chat and reference chip checks

Blocked by: 2

- [ ] 5.1 Move `chat-live` (17), `chat-picker` (2), `chat-remote` (6) and `chat-request-count` (1)
- [ ] 5.2 Move `reference-chips` (12)
- [ ] 5.3 Record, replay, and list the native actions that remain

## 6. Move connections, projects and notification checks

Blocked by: 2

- [ ] 6.1 Move `connections` (9) and `projects` (21)
- [ ] 6.2 Move `notifications` (9)
- [ ] 6.3 Record, replay, and list the native actions that remain

## 7. Move settings and binary checks

Blocked by: 2

- [ ] 7.1 Move `settings` (10) and `settings-request-count` (4)
- [ ] 7.2 Move `binary` (3)
- [ ] 7.3 Record, replay, and list the native actions that remain

## 8. Remove Playwright

Blocked by: 3, 4, 5, 6, 7

- [ ] 8.1 Check that `migration.md` has a passing replacement for each of the 172 declarations
- [ ] 8.2 Update the repository tests for one runner; see them fail
- [ ] 8.3 Delete the dependency, config, task, port helper, old checks and old helpers
- [ ] 8.4 Replace the `playwright` CI job with `technical`
- [ ] 8.5 Update `AGENTS.md`, `30-platform.md`, `scripts/design/briefs.ts` and the generated briefs

## 9. Verify the whole change

Blocked by: 8

- [ ] 9.1 Run `task check` and both replays from a clean state
- [ ] 9.2 Repeat the #326 checks and the two-worktree run
- [ ] 9.3 Draft the follow-up issue for stable `0.27.0` for the owner's approval
