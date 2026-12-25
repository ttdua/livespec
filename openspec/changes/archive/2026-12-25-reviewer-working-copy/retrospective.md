# Retrospective: reviewer-working-copy

## Wins

- The owner questioned the copy before any code was written. The change removes the problem of #310 and #311 instead of managing it.
- Measurements decided the design: a warm Rust build in the locked worktree took 1 s with nothing recompiled.
- The runs with the real `nono` found what unit tests could not: compilers that did not start on Linux, `NONO_ALLOW` opening a locked folder, and a folder swapped for a link before the start.

## Misses

- The first check of `nono` on Linux tried only file content. That file modes stay changeable came out after the brainstorm was approved, so the owner was asked again.
- Task 5 raised the prompt set version, but its plan did not name the browser recordings that hold it. The full e2e run after the last task found it.
- `packages/session-pool` read `process.env` against a repository rule. Neither the task's tests nor its review ran the repository tests.
- The first race test could pass without reaching the code it guards.

## Plan deviations

- Build folders and caches are opened by a macOS rule instead of a grant, because a grant follows a link.
- The user is told about build folders that stay closed because of git data or a failed check.
- An agent folder that leads into a project, the data directory or a program folder stops the session with a reason.
- The accepted Linux limits are named in the spec and the README.

No public contract differs from the plan. The internal ones are listed in `apply.md`.

## Skill/workflow compliance

- Every task passed its review; the final review led to one fix wave with its own review. No hook was bypassed.
- The parent committed receipts only while no implementer worked in the same worktree.
- `main` was merged twice before the code review gate, because #402 changed two requirements of this change.

## Surprises

- Unrelated tests failed once each under load: `sessions.test.ts`, `drafts.check.ts`, `idle-stream.test.ts` and `chat-live.check.ts`. All passed when repeated; no cause is known.

## Promote candidates

- A change of `PROMPT_SET_VERSION` needs the recordings that hold the version text recorded again.
- A task's checks include `bun test tests/repo`.
- A sandbox is judged by content, modes, times and links, not by content alone.
