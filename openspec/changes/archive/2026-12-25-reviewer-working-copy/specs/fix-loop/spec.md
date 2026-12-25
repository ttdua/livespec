## MODIFIED Requirements

### Requirement: Reviewer task
A reviewer SHALL always be a new session. Its task SHALL name the reviewed commit, the diff range and the persona, list the pack skills of the matching reviewer policy, and say that the reviewer works in the change's worktree, which is locked and may move past the reviewed commit, so that the range is read with git. The range SHALL end at the round's reviewed commit and start:
- for a re-review, at the commit reviewed by the latest completed round of the same subject and persona in the same phase, in any iteration; rounds of another phase do not count, so the first review in a phase sees the whole diff;
- for a first whole-change review, at the merge base of the change branch and the integration branch;
- for a first unit review, at the unit's first start receipt, ending at the unit's latest finish.

The task of a re-review SHALL hold that round's findings with their dispositions as data, and say to check each fix and to report new defects only inside the range. The session SHALL be opened with a work brief of kind `reviewer` holding the size of the diff, and its work SHALL name, as `implementerModel` for the decider, the model that built the work: the implementer's, or the main session's for an inline unit; for a whole change, the model that built most units, the first in plan order on a tie.

#### Scenario: First review range
- **WHEN** the integration branch was merged into the change branch and a first whole-change reviewer is dispatched
- **THEN** its range starts at the merge base, so the commits merged in are not part of it

#### Scenario: Task names the shared worktree
- **WHEN** a reviewer is dispatched
- **THEN** its session is opened in the change's worktree, and its task names the reviewed commit and does not ask for a checkout

#### Scenario: Re-review is scoped and fresh
- **WHEN** round 1 reviewed `abc1` with finding `f1`, closed `fixed`, the head is now `abc2`, and a reviewer is dispatched again
- **THEN** a session other than the first one receives a task with range `abc1..abc2` that holds `f1` and its disposition

#### Scenario: Cancelled round is not the base
- **WHEN** round 1 reviewed `abc1`, round 2 at `abc2` was cancelled, and round 3 is opened at `abc3`
- **THEN** its range is `abc1..abc3`

#### Scenario: Review of an earlier phase is not the base
- **WHEN** a whole-change round was completed at `abc1` in the `build` phase, the change enters `review` with the head still `abc1`, and a whole-change reviewer is dispatched
- **THEN** its range starts at the merge base and ends at `abc1`, and its task holds no findings of the earlier round

### Requirement: End of a review dispatch
A review dispatch SHALL end when its round is completed, and a verifier dispatch when every one of its findings has a verdict from the verifier's task or is closed. Ending SHALL close the session and send the main session one `signal` with the round and its number of findings, or with the verdicts, `unclear` included. When the head of the change branch is then not the commit the round reviewed, or not the head at the verifier's dispatch, the `signal` SHALL say that the result is outdated: a review has to be repeated once its findings are closed, a verification at once. The result itself is kept, and the round counts towards the round cap. A verifier dispatch stored without a head, and a round or verification that is complete when its dispatch is cancelled and whose head cannot be read, MUST NOT be called outdated. A verifier dispatch that is cancelled while it is still being opened MUST NOT be reported as done when no verdict was given. When the subagent's turn ends before that, it SHALL be reminded once; after the next such turn, or when its session fails with no successor for its task, the dispatch SHALL be cancelled: a reviewer's round is cancelled, and the main session is told by a `signal`.

#### Scenario: Review completed
- **WHEN** a reviewer submits two findings, completes its round and the effects run
- **THEN** its session is closed and the main session holds one `signal` naming the round and 2 findings

#### Scenario: Reviewer dies
- **WHEN** a reviewer's agent exits before completing the round
- **THEN** the round is cancelled, the main session is told, and a new reviewer can be dispatched for the subject

#### Scenario: Verdicts given
- **WHEN** a verifier of `f1` and `f2` has given a verdict on both
- **THEN** its session is closed and the main session holds one `signal` with both verdicts

#### Scenario: Finding could not be checked
- **WHEN** a verifier of `f1` has given the verdict `unclear`
- **THEN** the dispatch has ended, the `signal` names `f1` as `unclear`, and `f1` is still open

#### Scenario: Change moved during the review
- **WHEN** a reviewer opened at `abc1` completes its round after a unit merge moved the head to `abc2`
- **THEN** the `signal` names the round and its findings and says that the result is outdated

#### Scenario: Change moved during a verification
- **WHEN** a verifier dispatched at `abc1` gives its last verdict after the head moved to `abc2`
- **THEN** the `signal` holds the verdicts and says that they are outdated

#### Scenario: Finding closed before its verdict
- **WHEN** a verifier of `f1` and `f2` has given a verdict on `f1` and `f2` is closed
- **THEN** the dispatch has ended and its session is closed

#### Scenario: Reviewer goes silent
- **WHEN** a reviewer ends two turns without completing the round
- **THEN** it received one reminder and the round is cancelled after the second turn
