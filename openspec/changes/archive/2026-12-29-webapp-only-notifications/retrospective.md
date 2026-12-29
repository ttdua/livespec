# Retrospective

## Wins

- The cause was removed instead of silenced: one unit test run called `osascript` 51 times before the change; no source calls it now.
- About 900 lines of production code are gone, and the count in the tab title and the badge kept its tests.
- The strict replays confirmed that only the recordings with the removed header text had to be recorded again.

## Misses

- The guard went through three corrections. It first accepted every `::Notification`, then missed a quoted key, then read Svelte and Rust with a TypeScript tokenizer. The last one was known at the end of iteration 1 and was fixed only after the verification reported it.
- The plan named four files with stale recordings; a scan found a fifth, `project-delete.journey.ts`.

## Plan deviations

- The `waitingRequests` override of `NotificationAdapters` was removed too, because only the deleted tests used it.
- `notificationCalls` takes the path of the file as well as its text.
- Recordings that held a removed text only in `goneAnchors` were recorded again too.

## Skill and workflow compliance

- Tasks ran one after another. Each had its own review, and the whole branch had one more.
- Two test runs were stopped by the parent to make room for fixes. They are not counted as evidence.

## Surprises

- The Svelte compiler returns the comments of scripts and markup expressions with their offsets, so no parser of our own was needed.
- The first commit was refused by the hook because the installed packages were older than the lockfile.

## Promote candidates

- A guard that reads source text needs comment rules for each file type. `tests/repo/comment-ranges.ts` can serve the next one.
- Share the Rust comment rules with `scripts/lint/rust-attributes.ts` at the next change of that script.
