# Retrospective: ui-settings-pools

## Wins

- Running the app before fixing changed the answer twice. The review of task 7 said that a refused row disappears. Two browser tabs showed the reverse: the list stayed old, because SvelteKit drops a refreshed query when a form answers with issues.
- The whole-branch review found what no review of a single task could see: the values of one project were shown and stored in another.
- New checks were tried against broken code. This caught a check that passed for the wrong model id.

## Misses

- Four selects on `main` lost their saved value after a save, and nobody had noticed. The recorded browser steps had even stored the wrong value as the expected end state.
- The first plan did not say how a hidden provider key behaves when the provider moves.
- `verify` found gaps that the scenario table of the plan had hidden: it named tests that covered less than their scenario.

## Plan deviations

- A refusal for an entry that no longer exists is returned as the form's result. This needed a delta for `orchestrator-providers`, which the proposal did not have.
- The key of a provider with authentication `none` is cleared before the provider moves to another origin.
- Forms of the project settings page have one instance per project. This also fixes the pack, skill, MCP and denial forms of `main`.

## Skill and workflow compliance

- Every task was reviewed before its merge. Some small fixes after a review were only read by the parent agent.
- The parent agent wrote three late commits and the second merge resolution itself. They were reviewed afterwards, except `5157844f`, which applies two minors of the last review.
- Apply took two iterations.

## Surprises

- SvelteKit keeps the input of a form instance after the form leaves the page.
- A recording can hang on a model request that is never answered (#412).

## Promote candidates

- A select in a form that stays open needs `defaultValue`.
- A form for one entity needs its own instance, `form.for(id)`, and a remount when the entity changes.
- Query updates do not reach the browser when a form answers with issues.
