## 1. Skip unchanged lints

Blocked by: none

- [ ] 1.1 Add stub commands and `tests/repo/lint-skip.test.ts`, which runs the real `Taskfile.yml` in a temporary project and observes which lints run
- [ ] 1.2 Add the coverage test for the sources of `lint:ts`, `lint:rust` and `lint:go`
- [ ] 1.3 Declare `sources` and the success marker for the three language lints in `Taskfile.yml`
- [ ] 1.4 Add the success marker to the four `lint:types` leaves and adapt the command assertions in `tests/repo/scripts.test.ts`
- [ ] 1.5 Document skipping and `task --force` in `AGENTS.md`, guarded by `tests/repo/agents-md.test.ts`
- [ ] 1.6 Measure `task lint` on the real repository after a documentation, a TypeScript and a Rust change, and run `task check`
