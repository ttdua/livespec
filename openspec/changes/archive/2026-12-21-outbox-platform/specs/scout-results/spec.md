## MODIFIED Requirements

### Requirement: Scout effects and reconcile in the app
The composition root SHALL contribute the scouts effect handlers to the effects dispatcher, which runs their effects without waiting for its timer because every commit that enqueues effects wakes it, and SHALL attach the survey item source to the references projector. It SHALL subscribe to `session.ended` before the session pool recovers, and reconcile the task of every ended `scout` session. At start, after the effects dispatcher starts, it SHALL reconcile every open survey; sessions that the pool's recovery ends later reach the subscription.

#### Scenario: Shaping scout loop through the app
- **WHEN** a Shaping session of the app container calls `dispatch_subagent`, the scout session calls `record_scout_findings` with one valid finding and then `submit_scout_result`, and the effects run
- **THEN** the Shaping session holds exactly one `signal` Input with the summary, and the scout session is `closed`

#### Scenario: Delivered once after a restart
- **WHEN** a scout submits its result in an app container, the container is disposed before the effects run, and a new container on the same store starts and runs its effects
- **THEN** the Shaping session holds exactly one result Input

#### Scenario: Scout fails and is reported
- **WHEN** a scout dispatched in the app container records one finding and its agent exits
- **THEN** the survey is `abandoned` and the Shaping session holds one result Input naming state `abandoned`

#### Scenario: Missed end is repaired at start
- **WHEN** an open survey's only scout session is `failed` in the store and a new app container starts
- **THEN** the survey is `abandoned` and the dispatching session holds one result Input
