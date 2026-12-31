## Why

Milestone M1 is accepted when the user approves a Shaping and then a spec with a real agent. Both reviews can be asked for since #454, but the user cannot read the spec in the Define gate, and an approval is not tied to what was shown. An edit made while an answer is submitted is approved unseen, a Shaping review can be closed behind the Shaping's back, and notes or comments given with an approval get lost (all reproduced). This change (issue #456) shows both reviews in full and makes one rule hold: an approval covers what the user saw, and what the user writes reaches the work.

## What Changes

**Checks of an answer**
- From: the content version, the review findings and the conditions of a Define gate are read before the transaction that stores the answer
- To: they are read in that transaction, for every request kind
- Impact: non-breaking for users; the ports of the user answers change

**Owner of a Shaping review**
- From: `open`, `revise` and `withdraw` of the requests service accept a `shaping-review`
- To: they refuse it with `owned-by-shaping`, also when it is closed; only the Shaping opens and withdraws it
- Impact: **BREAKING** for callers of the package; no production code does this

**Approval of a Shaping**
- From: it takes the brief as submitted; notes stay on the request; a taken name gets a suffix the user never saw
- To: it takes the name, priority and dependencies the user left on each proposed change, the notes and comments, and the final names shown. A name taken meanwhile makes it `stale`
- Impact: **BREAKING** for callers of `@livespec/shapings/review`; the app is the only one

**Words of the user**
- From: comments given with an answer are stored and not sent
- To: the Input of an answer holds them; notes on a Shaping approval reach every created and amended change, a comment on a proposed change that change
- Impact: the text of the answer Input grows when there are comments

**New views**
- Shaping review: the brief with its proposed changes editable, final names, dependency graph and findings
- Define gate: the change document and every operation of the spec delta as New, Changed or Removed, with word diffs, WHEN/THEN cards and a raw diff
- Inline comments on a requirement, a scenario or a proposed change, also shown with the round they were given in
- An answer can be submitted only while the content on screen is the content it covers

**Shaping agent**
- `livespec-shaping` says what to do while a brief is in review and after requested changes

## Capabilities

### New Capabilities
- `ui-review-shaping-define`: the main views of the Shaping review and the Define gate, their inline comments and edits

### Modified Capabilities
- `requests`: checks in the transaction of the answer; the owner of a Shaping review; comments in the answer Input; what a Shaping decision is given
- `shaping`: an approval takes the reviewed proposal, notes and comments; storage-free entry with the rules of a proposal; one more refusal code
- `change-lifecycle`: preview of the names a list of base names would get
- `durable-docs`: the draft and its validation read through a caller's transaction
- `review-findings`: the findings report read through a caller's transaction
- `mcp-tools-change`: the label of a comment in the status of a change
- `composition-root`: wiring of the checks bound to the answer's transaction
- `ui-request-frame`: what a main view is given and reports back; comments of earlier rounds; the briefing of a kind that shows it itself
- `role-prompts`: the Shaping skill; prompt set version 7

## Impact

- **Packages:** `requests`, `shapings`, `changes`, `durable-docs`, `reviews`, `prompts`, `mcp` (the label of a comment in `get_status`).
- **App:** two features under `apps/web/src/lib/features/` (`define-gate`, `shaping-review`), the request frame, the composition of the user answers, the dev fixture.
- **Database:** no migration. Comments gain an optional label inside their stored JSON; stored ones stay readable.
- **Dependencies:** none. The word and line diff is written here.
- **Tests:** one replayed journey per user scenario, with recordings; the journey for a kind without a view moves to the Plan gate.
- **Not included:** the Plan gate (#457), the Ship gate and finding dialogs (#460), timeline rows (#464).
