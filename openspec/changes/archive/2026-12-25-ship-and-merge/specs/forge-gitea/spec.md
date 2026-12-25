## ADDED Requirements

### Requirement: Gitea required checks
The adapter SHALL read the pull request's base branch and, when `enable_status_check` is true, SHALL treat each entry of `status_check_contexts` as a glob pattern over the whole status name, where `*` matches any characters including `/`. Every status that matches a pattern SHALL be marked required; a pattern without a match SHALL be listed once as `pending` and required, with the pattern as its name. A pattern that cannot be read as a glob MUST match only the name equal to it. A 404, or a 403 that is not a rate limit, to the branch read, or missing fields, MUST count as no required check; any other failure, a rate limit included, MUST fail the call.

#### Scenario: Named check is required
- **WHEN** the base branch requires `ci / ci-ok (pull_request)`, and the head has successful statuses `ci / go (pull_request)` and `ci / ci-ok (pull_request)`
- **THEN** the summary is `success` and only `ci / ci-ok (pull_request)` is marked required

#### Scenario: Pattern matches several checks
- **WHEN** the base branch requires `ci / *` and the head has statuses `ci / go (linux/amd64)` and `docs / build`
- **THEN** only `ci / go (linux/amd64)` is marked required

#### Scenario: Pattern without a report
- **WHEN** the base branch requires `e2e / *` and no status matches
- **THEN** the summary is `pending` and lists `e2e / *` as `pending` and required

#### Scenario: Rate limit does not hide a required check
- **WHEN** the branch read answers 429 with `retry-after: 900`
- **THEN** the call fails with `rate-limited`

#### Scenario: Status check switched off
- **WHEN** the branch answers `enable_status_check` false with contexts listed
- **THEN** no check is marked and none is added

### Requirement: Gitea branch deletion
The adapter SHALL delete a branch with `DELETE /branches/<branch>`. An answer 404 MUST succeed; any other failure keeps its code.

#### Scenario: Branch deleted
- **WHEN** branch `livespec/per-ip-cap` is deleted and Gitea answers 204
- **THEN** the call succeeds and the request path ends with `/branches/livespec/per-ip-cap`

#### Scenario: Branch already gone
- **WHEN** Gitea answers 404
- **THEN** the call succeeds

## MODIFIED Requirements

### Requirement: Gitea check summary
The adapter SHALL summarise the checks of a pull request's head commit from every page of its commit statuses, ignoring the combined `state` field. A status `pending` SHALL count as `pending`; `success` and `skipped` as `success`; `error`, `failure` and `warning` MUST count as `failure`. Required checks without a report SHALL be listed as "Gitea required checks" says before the state is computed. The summary MUST be `none` without checks, else `failure` if any check failed, else `pending` if any is pending, else `success`.

#### Scenario: Head without statuses
- **WHEN** the head's combined status answers `state` `pending` with no statuses and the base branch requires no check
- **THEN** the summary is `none` and lists no checks

#### Scenario: Warning fails the summary
- **WHEN** the head has one status `success` and one status `warning`
- **THEN** the summary is `failure` and lists both checks

#### Scenario: Pending status
- **WHEN** the head has one status `success` and one status `pending`
- **THEN** the summary is `pending`

### Requirement: Gitea pull requests
The adapter SHALL create, update, read (with all its comments) and close a pull request, writing the body with the marker line on create and on every update that sets a body. A pull request whose `merged` field is true SHALL read as `merged` with `merge_commit_sha` as its merge commit; an unmerged one MUST read without a merge commit. Gitea gives the current head of the branch as `head.sha` and, once the branch is deleted, `refs/pull/<n>/head` as `head.ref`; the adapter SHALL therefore read the head sha of a merged pull request from the ref `refs/pull/<n>/head`, and the branch name from `head.label` when it is not empty. When that ref cannot be read, the call MUST fail, with `unavailable` instead of `not-found`, and MUST NOT answer `head.sha`. A pull request whose `head.repo` is null or is not its `base.repo` SHALL read with `fromFork: true`. Creating a pull request when one already exists for the head MUST fail with `conflict`.

#### Scenario: Pull request body carries the marker
- **WHEN** a pull request is created with body `P` and later updated with body `Q`
- **THEN** the create request carries the marker line, a blank line and `P`, and the update request the marker line, a blank line and `Q`

#### Scenario: Update without body keeps the body untouched
- **WHEN** a pull request is updated with only a title
- **THEN** the update request carries no `body` field

#### Scenario: Head of a merged pull request
- **WHEN** a merged pull request answers `head.sha` `c2`, `head.ref` `refs/pull/7/head` and `head.label` `livespec/x`, and the ref `refs/pull/7/head` is at `c1`
- **THEN** its head is `livespec/x` and its head sha `c1`

#### Scenario: Head of a merged pull request is not readable
- **WHEN** a merged pull request is read and the read of its ref answers 404
- **THEN** the call fails with `unavailable`, and its details name the branch

#### Scenario: Merged state
- **WHEN** a pull request is read whose answer is `closed` with `merged` true and `merge_commit_sha` `def`
- **THEN** its state is `merged` and its merge commit is `def`

#### Scenario: Pull request from a fork
- **WHEN** three pull requests are read whose `head.repo` is the base repository, another repository, and null
- **THEN** the second and third have `fromFork: true` and the first has no such mark

#### Scenario: Duplicate pull request
- **WHEN** a pull request is created and Gitea answers 409
- **THEN** the call fails with `conflict`
