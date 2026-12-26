# Retrospective: orchestrator-context

## Wins

- Probes on the installed pi-durable came before the design. They showed that a throwing compaction hook falls back to a model call, so the hook was built to never throw.
- Reviews of the specs and of the plan found a lost `Just answer` pick, a size sum that did not hold, and lost notices before any code was written.
- One lock per message replaced a rule for each pair of competing calls.

## Misses

- The brainstorm said that 25 % of the window is kept after a compaction. The arithmetic for a 32k model did not allow that for every model, and it was found only in the spec review.
- Two idempotency keys did not name their target. The first was found by the implementer of Task 4, the second by its reviewer.
- The prompt version bump made five browser recordings stale. The plan did not foresee it; the implementer of Task 9 found it.
- During finalize a browser run without a time limit was stuck for 37 minutes on a dead dev server.

## Plan deviations

- The keys of a forwarded message and of a redirect to a new Shaping gained the change id and a title hash.
- Extra files keep imports one way: see design D12.
- Task 6 has no final approval of its reviewer. The open point, withdrawn questions in the wake read, was ruled after a probe showed that they leave by themselves.
- Verify ran twice; the first run left three warnings, the second one.

## Skill/workflow compliance

- `main` was merged, not rebased, so reviewed commits keep their hashes.
- One implementer switched to another commit and back, and one wrote a test into the wrong checkout and restored it. Both reported it, and the branches were checked.
- No git hook was bypassed.

## Surprises

- After Vite reloads a module, the dev server answers 500 to every page. It happens on `main` too: #443.
- A run ends after 20 tool rounds, so a large backlog is not fully handled by the model: #435.

## Promote candidates

- An idempotency key names everything that makes the action a different one, the target included.
- A change to shipped prompt texts lists the browser recordings that hold the prompt version.
- Give every long command a time limit and watch the service it depends on.
