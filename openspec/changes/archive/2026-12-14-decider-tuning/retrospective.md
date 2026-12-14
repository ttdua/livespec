# Retrospective: decider-tuning

## Wins

- Every task review, the whole-branch review and verify ran on the same plan. Every spec scenario has a test, and a fresh full run gave 5245 pass, 0 fail.
- Lanes worked twice: tasks 1–3 ran in parallel, then tasks 5 and 6. All five lane merges were conflict free.
- The pure planner (`domain/tuning/`) let most behaviour be tested on plain arrays, with no store or clock.

## Misses

- Most implementers wrote code before tests, so there was no separate RED step. Reviewers judged the tests meaningful, and task 7 made up for it with mutation checks, but the TDD order in the plan was not followed.
- Task 5's first review found two spec errors in the margin rules: an effort target edit lifted the margin cooldown, and a margin revert could overwrite an owner edit. Planning had missed both.
- The final review found that the overview lacked the "blocked" state the spec requires. The plan's `TuningOverview` contract had no room for it.

## Plan deviations

- The planner was split into more units than the plan listed: `revert-check`, `cut-set-step`, `state`. The service also gained extra files: `tuning-types`, `tuning-entries`, `tuning-state-book`.
- The tuning queue gained `run(fn)`, so edits and steps never interleave.
- `TuningLifecycleToken` holds `idle()` as well as `detach`.
- `ModeOverview.states[].blocked?` was added. The user approved it.

## Skill/workflow compliance

- Brainstorm, final and code-review gates were all held with the user. The spec and plan reviewers ran before the final gate, and the plan needed three rounds.
- The ledger and its rulings were kept. There was one ruling, on parallel lanes.

## Surprises

- The first reading of the issue (pure position-rule tracking, with reviewer decisions filtered out) would have forced the mix whatever the work was. The brainstorm moved the design to calibration within a band, with a quality guard on lowering.
- The decision request at session creation carries no description of the work, so Jev scores it on thin information. This is tracked in #171.

## Promote candidates

- When a plan has a contract for an overview or read model, check each spec "show X with its reason" item against the contract fields while planning.
- Implementer briefs should demand the RED output in the report before any implementation commit.
