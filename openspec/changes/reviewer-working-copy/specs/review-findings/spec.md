## MODIFIED Requirements

### Requirement: Verifier verdicts and rebuttals
`submitVerdicts` SHALL take the verifier session and 1 to N verdicts, each a finding id, a verdict `confirmed`, `refuted` or `unclear` (the verifier could not check the finding) and a non-empty reason, SHALL validate and answer each item on its own, and MAY be called any number of times; a later verdict on a finding SHALL replace the earlier one and the history SHALL be kept. A `refuted` finding SHALL be shown as `disputed`; an `unclear` one MUST NOT. `rebutFindings` SHALL record 1 to N rebuttals, each a finding id and non-empty evidence, answered per item. Neither a verdict nor a rebuttal SHALL close a finding. A verdict item with an empty reason or an unknown verdict MUST be refused with `invalid-verdict` and a rebuttal with empty evidence with `invalid-rebuttal`; a verdict or a rebuttal item on an unknown finding MUST be refused with `finding-not-found`, and on a closed finding with `finding-closed`; the other items of the call are still recorded.

#### Scenario: Refuted finding stays open
- **WHEN** a verifier refutes finding `f1` with reason "covered by guard at line 12"
- **THEN** `f1` is shown `disputed` with that reason and is still open

#### Scenario: Finding that could not be checked
- **WHEN** a verifier submits `unclear` for finding `f1` with reason "the build may not write to gen/"
- **THEN** `f1` shows the verdict `unclear` with that reason, is still open and is not `disputed`

#### Scenario: Verdicts in one batch
- **WHEN** a verifier submits verdicts confirming `f1`, refuting `f2` with a reason, and one for unknown finding `f9`
- **THEN** `f1` is confirmed, `f2` is `disputed`, the answer lists `f9` as refused with `finding-not-found`, and all three findings that exist are still open

#### Scenario: Later verdict replaces the earlier one
- **WHEN** `f1` is refuted and then confirmed by another verifier
- **THEN** `f1` shows the confirmed verdict, is no longer `disputed`, and `listFindings` keeps both verdicts in order

#### Scenario: Rebuttal is evidence only
- **WHEN** the main agent rebuts `f1` and `f2`, and `f2` does not exist
- **THEN** `f1` holds the rebuttal and is still open, and `f2` is refused with `finding-not-found`
