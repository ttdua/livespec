## Design Summary

**Intent.** Effort is the care each step needs (#171: tier = capability, effort = care, model = fit). Today the decider is never told about risk: every caller sends `riskSignals: []` and `risky` is never set in production, so a session that writes a data migration can be decided `low` like a copy fix. This change lets risk reach the decider and puts a floor under effort when the work is risky.

**What risk means in livespec.** Sessions never act on a real system: they edit code and run tests in a worktree, and a human passes the Ship gate before a merge. So the pi-jev-pilot `risky` rubric ("runs something against a real system with lasting effect") does not fit: by that rubric a migration that is only written and tested is not risky. In livespec the risk is **a mistake that passes Verify, review and the gates, gets merged and released, and cannot be undone by reverting the code**. Extra care pays only when a mistake is costly **and** the ordinary checks tend to miss it. Every item below was kept or dropped against that test.

**Who reads what.** The System One decider never reads the repository: it sees only the JSON state and the question text, so a path is a name to it, not content. Therefore:

- Signals are derived **in livespec code** by matching paths, and the floor is applied **in livespec code**; neither depends on the decider understanding a path.
- The decider receives each signal **with its meaning** (for example `migration`: changes a database schema or data migration; applied on release, not undone by reverting the code), never the matched paths. Purpose: its effort and risk answers stay consistent with what livespec already knows for sure.
- The risk questions are anchored on what the decider can read: `work` (summary, notes, unit description and acceptance), `riskSignals`, and the names in `facts.files` as hints of the area only. The instruction says it sees descriptions and path names only, never file contents, and answers from what the work says it changes; with no description of the change, it answers low rather than guessing.
- No new path is sent: `facts.files` stays as #171 defined it (scope hint for the tier). The inline units' files used to derive the main session's signals are not added to the request.

**What the owner sees.** A unit touching `db/migrations/` makes its session send the risk signal `migration` and is never decided below `high`. A brief for a copy fix with no risk signal and no risk answer can still be decided `low` or `medium`.

**Scope (kept).**

| Item | Why |
|---|---|
| Risk signal `migration`, derived in code from file paths (`migrations/` directory, `.sql`), sent with its meaning | A data or schema mistake is applied when released and reverting the code does not restore the data; tests on empty fixtures rarely catch it. The path rule is exact and already exists (the `data` tag inference). |
| Question `risk:irreversible` (noul, anchored) | "If a mistake here were merged and released, would reverting the code undo its effect?" Covers data, published contracts and history without guessing from paths. |
| Question `risk:security` (noul, anchored) | A security mistake keeps the tests green, exactly the kind of mistake ordinary checks miss. |
| Effort floor `high` | A derived signal, or a risk answer above a threshold, raises the effort of the decision to at least `high`. The cost is asymmetric: an unneeded `high` costs tokens, a missed migration bug costs data. Tuning moves cut points toward a target mix, so without a floor tuning alone could push risky work below `high`. |
| Floor on effort re-decisions too | Otherwise a milestone re-decision lowers a risky session below `high`, breaking "never decided below `high`". |
| Signals of the main session from its inline units | The main session opens at Start, before units exist, and implementer sessions are not opened yet (#43). Its signals are derived from the files of the change's active units it builds inline, at launch and again at every effort re-decision, so the floor applies once the plan exists. The same derivation will serve implementer sessions when #43 opens them. |
| Rules fallback sees the risk | Work with a derived signal is passed to the rules as risky, so the existing rules risk floor (`decider-rules`) applies when every entry fails. |
| Recorded for audit | Each decision records the risk signals sent, the risk answers and whether the floor raised the effort. |

**Dropped (no reason that survives the test above).**

- Signals from `auth`, public API/CLI or release paths: path names do not tell (`author.ts`, `oauth-icon.svelte`); CI and release mistakes show at once, which the effort anchors already rate `low`/`medium`; the decider judges these better from the brief and files through the two questions.
- A user "risky" flag on a change or unit: needs a schema change and a UI with no demand; the user can already say "be careful" in the change notes, which the brief carries.
- `risk:ambiguous`: ambiguity is a capability (tier) factor per #171, and define/plan gates already handle it.
- `security-review` need: model fit, belongs to `decider-needs-fit` #182 (not merged).
- Risk in build-mode decisions: risk does not decide inline vs subagent.
- Tuning reading the risk data: tuning works on scores, not on the floored level, so the floor does not skew its windows; the record is enough for audit.
- A stored, tunable threshold: tuning never touches the floor; a constant under the versioned rubric (recorded per decision) is enough and needs no migration.

**Existing requirements altered.**

- `decider-system-one` › *Valid answer is final*: the effort floor becomes part of how the effort of a decision is derived from the answer (as the cut points are), not a rule that overrides it. This reverses decision 8 of the `decider-system-one` brainstorm ("no risk floor"), for the reasons above (owner-approved).
- `decider-system-one` › *Request context* and *Session rubric*: the session request asks `risk:irreversible` and `risk:security` and sends derived signals; the rubric version is raised to 2. The effort request sends the derived signals.
- `decider-system-one` › *Effort level from cut points* / `decider-tier-scoring` › *Effort at creation*: after the cut points, the floor applies.
- `decider-system-one` › *Recorded decisions and events* / `decider-tier-scoring` › *Session decision record*: the risk signals, risk answers and floor are recorded.
- `session-pool` › *Session decision* and the effort re-decision path: the pool sends the session's derived risk signals instead of `[]` and passes the work to the rules as risky when a signal is present.

## Alternatives Considered

### Alternative A: Port the pi-jev-pilot `risky` question and floor
- **Approach**: one `risky` noul with the pi-jev-pilot anchors and its `> .7` floor.
- **Pros**: proven wording and threshold.
- **Cons**: its anchors judge acting on a real system, which livespec sessions never do; a migration that is written and tested answers `false`.
- **Why not chosen**: it measures the wrong risk for livespec.

### Alternative B: Issue scope as written
- **Approach**: path signals for auth, migrations, API/CLI and release; a user risky flag; `risk:ambiguous`; a stored tunable threshold; tuning reads risk.
- **Pros**: broad coverage.
- **Cons**: path guesses fire on unrelated files and buy `high` effort for nothing; the flag needs a migration and UI nobody asked for; ambiguity is a tier concern; a tunable threshold has no tuner.
- **Why not chosen**: each extra item failed the costly-and-missed test.

### Alternative C: Questions only, no derived signal and no floor
- **Approach**: ask the decider about risk and leave the effort to its answer.
- **Pros**: keeps "a valid answer is final" untouched.
- **Cons**: no guarantee: a migration can still be decided `low`, and tuning can drift risky work down.
- **Why not chosen**: fails the acceptance criterion "never decided below `high`".

## Agreed Approach

Livespec-specific risk (owner-approved): one exact derived signal (`migration`), two anchored risk questions (`irreversible`, `security`), a `high` floor on creation and re-decision effort driven by either, signals of the main session derived from its inline units, the rules told the work is risky, and the risk data recorded for audit.

## Key Decisions

1. Risk in livespec = a mistake that survives the checks and cannot be undone by reverting; only items that are costly and missed by ordinary checks are kept (owner).
2. Derived signals: `migration` only, derived in code and sent with its meaning, never with the matched paths (owner, on my proposal).
8. The decider reads no files: risk questions are anchored on the work's descriptions and the signals; no path is added to the request (owner).
3. Questions: `risk:irreversible` and `risk:security`; no `risk:ambiguous` (owner, on my proposal).
4. The floor is reinstated as part of the decision, reversing the earlier "no risk floor" decision (owner).
5. The floor also holds on effort re-decisions (owner, on my proposal).
6. Main-session signals come from its inline units' files, recomputed at launch and each effort re-decision (owner, on my proposal).
7. The threshold is a constant of the rubric version, not a stored or tuned parameter; no user risky flag; no `security-review` need (owner, on my proposal).

## Open Questions

- None for the owner. The threshold value and the anchor wording are design decisions.
