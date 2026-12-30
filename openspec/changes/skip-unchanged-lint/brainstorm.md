## Design Summary

`task lint` runs in the `pre-commit` hook. Today only its type checks are skipped when their input is unchanged; the TypeScript, Rust and Go lints run on every commit, also on one that changes only documentation.

After this change each of the three language lints is skipped when nothing it reads has changed since it last passed:

| Commit changes | TypeScript lint | Rust lint | Go lint |
|---|---|---|---|
| Documentation or a workflow only | skipped | skipped | skipped |
| TypeScript or Svelte only | runs on the whole repository | skipped | skipped |
| Rust only | skipped | runs on the whole workspace | skipped |
| Go only | skipped | may run | runs on the whole module |

The Rust lint reads the whole `crates/` folder, so any file changed there runs it, also a TypeScript or Markdown file.

Rules:

- A language lint that runs always checks all files of its language, never only the changed ones.
- Changed, added, deleted and renamed files all count as a change. So does a change to the lint configuration, the dependency lockfile or the task definition.
- A failed lint is never remembered as passed: it runs again until it passes.
- The comparison is with the last passed run, not with the last commit. A problem cannot be hidden by committing it with `--no-verify`: the next `task lint` finds it.
- Files that one language embeds from another count too. The Rust code embeds one TypeScript file and one JSON file, so a change to either runs the Rust lint.
- The format check and the exception check keep running on every commit. Each takes under half a second.

This extends the existing requirement `Skipped when unchanged` of the `ci-pipeline` capability, which covers only the type checks and the web build. `Local git hooks` is unchanged: the hook still runs `task fmt`, then `task lint`.

## Alternatives Considered

### Alternative A: Skip by language
- **Approach**: skip a whole language lint when none of its input changed.
- **Pros**: finds the same problems as today; uses the mechanism the type checks already use; the hook does not change.
- **Cons**: one changed TypeScript file still lints all TypeScript (4 to 5 seconds); a forgotten input would skip a lint wrongly.

### Alternative B: Lint only the changed files
- **Approach**: the hook passes the staged files to each linter.
- **Pros**: the TypeScript lint of one file takes 0.3 seconds.
- **Cons**: a change in one file can break a rule in another. When a function becomes `async`, the missing `await` is reported at its callers. The pull request workflow does not rerun lint, so such a problem would reach `main`. The whole hook gains little, because the type check of the web app takes 6 to 8 seconds and cannot check one file.
- **Why not chosen**: it weakens the only lint gate and saves little.

### Alternative C: Skip only Rust and Go
- **Approach**: as A, but the TypeScript lint always runs.
- **Pros**: fewer inputs to declare.
- **Cons**: a documentation commit still waits 4 to 5 seconds.
- **Why not chosen**: the TypeScript input can be declared by file type for the whole repository, so a new folder cannot be forgotten.

## Agreed Approach

Alternative A, chosen by the owner. It removes work that cannot find anything new, and it keeps every problem visible that the hook finds today.

## Key Decisions

- Input is declared broadly rather than minimally: an unneeded run costs seconds, a wrong skip lets a problem through.
- A repository test guards the declarations: every tracked file of a language, its configuration and every file embedded by Rust must be covered.
- Changing the installed Rust or Go version does not start a lint by itself. `task --force lint:rust` and `task --force lint:go` do, and `AGENTS.md` says so.
- Tests and builds are out of scope: the `pre-push` hook stays as it is.

## Open Questions

None
