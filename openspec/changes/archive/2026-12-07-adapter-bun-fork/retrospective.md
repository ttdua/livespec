# Retrospective: adapter-bun-fork

## Wins
- The virtual-id entry mechanism (`virtual:adapter-bun/entry` + `enforce: 'pre'` plugin in `vite.plugins.post`) worked in the real SvelteKit 3.5 / Vite 8 build on the first try; no fix to `index.js` was needed in Task 4.
- The fork diff stays at four files plus `src/entry.js`; the tarball diff in verify matched the README list exactly.
- The e2e test runs the real 85.6 MiB executable alone from an empty directory, so the acceptance criteria are tested end to end.

## Misses
- Task 3 needed one fix round: the README's `package.json` row omitted removed fields (`devDependencies`, `scripts`, metadata) and the pinned `peerDependencies`.
- The e2e start-up deadline (10 s) exceeded Bun's default 5 s test timeout until the final-review fix wave added `setDefaultTimeout(30_000)`.

## Plan deviations
- The pristine upstream README was replaced by a stub in Task 1 (decided during planning: it failed the repo format check), so the baseline commit is not a complete upstream copy.
- No contract deviations.

## Skill/workflow compliance
- SDD with one implementer and one task reviewer per task, sequential lanes, a whole-branch review and one fix wave; per-task TDD was reported by the implementers.

## Surprises
- A nested `packages/adapter-bun/.oxfmtrc.json` is honoured by oxfmt 0.81, so vendored files keep upstream style unchanged.
- `bun test` sets `NODE_ENV=test`, which leaks into a child `vite build`; the e2e forces `NODE_ENV=production`.
- Worktrunk reports the worktree branch as "unmerged" when it is merged only into the feature branch (it compares with `main`).

## Promote candidates
- Deferred to `app-daemon` (#16): graceful stop has no timeout and does not handle a `server.stop()` rejection.
- Small test gaps: the health `content-type`, `parsePort` boundaries, and the e2e `freePort` race.
