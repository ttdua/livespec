# Retrospective

**Wins**
- Trying the formatter before planning showed that Bun 1.5 formats `.svelte` files itself, so the dependency the issue expected was not needed.
- The owner refused the two `expect` exceptions. The replacement, a scrubber that telemetry needs in order to start, needs no exception and makes an unscrubbed client impossible.
- The formatting commit can be reproduced by running `bun fmt` on its parent, so nobody has to read 117 files.

**Misses**
- Clippy allows `unwrap` in constant expressions by default. The spec, the plan and two task reviews missed it; the whole-branch review found it.
- The first version of the Rust attribute check could take a production file for a test module. The task review found it.
- The Task 1 implementer committed on the feature branch, because its session started in that checkout. Later briefs required a branch check before every edit and commit.
- One verify run used `task --force`, which stores no checksum and so fails a test that asks for a current web build.

**Plan deviations**
- `clippy.toml` was added and `testModules` was narrowed. Both are recorded in `apply.md`.

**Skill and workflow compliance**
- Every task had a failing test first and an independent review. One fix round was needed in Task 2 and one fix wave after the whole-branch review.

**Surprises**
- `bun fmt` and `bun lint` read configuration and ignore files of tools the repository does not use, and narrow their checks without a message.
- `board-request-count.e2e.ts` failed twice under heavy load (#307).

**Promote candidates**
- A rule that refuses something needs a test on a deliberate violation for every place the rule names, constants included.
- A brief for a writer in another worktree needs the absolute path and a branch check.
