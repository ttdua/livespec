# Retrospective: ui-shell-dialogs

## Wins

- All three acceptance criteria of #49 are proven by Playwright against the dev server (stack restore, deep-link reload, live updates without polling), plus a binary test; 46 e2e and 1898 unit/repo tests green at finish.
- Parallel lanes for tasks 1–4 in child worktrees cut the first wave to about one task's wall time with no merge conflicts.
- Every task got a combined spec + quality review; three tasks needed one fix round each, and every fix was re-reviewed.

## Misses

- The plan named kit 2 `goto` options (`noScroll`, `keepFocus`, `replaceState`); kit 3 only has `replace` / `reset`. Caught in task 7, but design D3 stayed stale until finalize.
- The plan's 32-ref cap for the multiplexed live stream narrowed the spec ("without limit"); caught by re-review, fixed by chunking after a user decision.
- `if (dev) await import(...)` was assumed to keep the fixture out of the binary; measurement showed Rolldown still bundled it (`bumpFixture` ×4). Replaced by build-time selection (D11) in iteration 2.
- An implementer's first edit landed in the feature checkout instead of its lane worktree; caught by `git status` and reverted. Dispatches afterwards required absolute paths.

## Plan deviations

- `watchItem(ref)` → `watchItems(refs)`, one stream per 32 dialogs (HTTP/1.1 connection limit).
- History accounting via `page.state.dialogsPushed` instead of a counter with popstate deltas (`Esc` could leave the app after Back).
- `#dev-extensions` split into `#dev-extensions` + `#dev-adapters` (kit server-only import guard).
- Smaller internal ones are listed in `apply.md` "Contract deviations".

## Skill / workflow compliance

- Brainstorm, final and code review gates were run with the user; internal spec and plan reviews ran before the final planning gate.
- svelte-coding-standards structure check passes except 4 pre-existing findings outside the change.
- Verify ran three times (iterations 1–3); iteration 3 was docs-only after the finalize code review notes.

## Surprises

- Kit 3 emits a remote endpoint only for `.remote.ts` files in the server module graph; a barrel re-export is enough, an explicit import in `hooks.server.ts` was not needed for `draft.remote.ts`.
- Live streams through the compiled binary are cut by Bun's 10 s idle timeout; the e2e suite never idles that long. Tracked in #103.
- Concurrent builds and Playwright runs from sibling worktrees on the same machine caused one spurious e2e failure.

## Promote candidates

- A repository rule against test-only `if (dev)` branches in production modules, and the build-time `#dev-*` selection pattern, for every `ui-*` change.
- Check framework option names against installed types before they go into a plan (kit 2 vs kit 3).
- Run builds and e2e of sibling worktrees sequentially on a shared machine.
