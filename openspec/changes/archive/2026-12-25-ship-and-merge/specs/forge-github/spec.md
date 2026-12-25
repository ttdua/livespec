## ADDED Requirements

### Requirement: GitHub required checks
The adapter SHALL read the checks required for the pull request's base branch from the branch's `protection.required_status_checks.contexts` and from the `required_status_checks` rules that apply to the branch, and SHALL mark every check run and commit status whose name equals one of them. A required name without a check run or status SHALL be listed once as `pending` and required. A 404, or a 403 that is not a rate limit, to either read (here a 403 whose message names a rate limit is one too, also without the headers of "GitHub rate limits"), or a branch answer without `protection`, MUST count as no required check from that source; any other failure, a rate limit included, MUST fail the call.

#### Scenario: Branch protection marks its checks
- **WHEN** the base branch requires `build` and `e2e`, and the head has successful runs `build` and `lint`
- **THEN** the summary is `pending` with `build` marked required, `lint` not marked, and `e2e` listed as `pending` and required

#### Scenario: Ruleset adds a required check
- **WHEN** the branch has no protection and a `required_status_checks` rule names `ci-ok`, which succeeded
- **THEN** the summary is `success` and `ci-ok` is marked required

#### Scenario: Rules are not readable
- **WHEN** the rules read answers 403 and the branch has no protection
- **THEN** the call succeeds and no check is marked

#### Scenario: Rate limit does not hide a required check
- **WHEN** the rules read answers 403 with `x-ratelimit-remaining: 0` and a reset 15 minutes later
- **THEN** the call fails with `rate-limited`

#### Scenario: Secondary rate limit does not hide a required check
- **WHEN** a branch read answers 403 with the message `You have exceeded a secondary rate limit` and without `retry-after`
- **THEN** the call fails with `rate-limited`

#### Scenario: Rules read fails
- **WHEN** the rules read answers 502
- **THEN** the call fails with `unavailable`

### Requirement: GitHub branch deletion
The adapter SHALL delete a branch with `DELETE /git/refs/heads/<branch>`. An answer 404, or 422 whose message says that the reference does not exist, MUST succeed; any other failure keeps its code.

#### Scenario: Branch deleted
- **WHEN** branch `livespec/per-ip-cap` is deleted and GitHub answers 204
- **THEN** the call succeeds and the request path ends with `/git/refs/heads/livespec/per-ip-cap`

#### Scenario: Branch already gone
- **WHEN** GitHub answers 422 with message `Reference does not exist`
- **THEN** the call succeeds

#### Scenario: Protected branch
- **WHEN** GitHub answers 422 with another message
- **THEN** the call fails with `invalid`

## MODIFIED Requirements

### Requirement: GitHub check summary
The adapter SHALL summarise the checks of a pull request's head commit from every page of its check runs and from the statuses of its combined commit status (one request of up to 100 statuses); the combined `state` field MUST be ignored. When the check runs exceed 10 pages the call MUST fail with `unavailable` rather than summarise a partial list. Required checks without a report SHALL be listed as "GitHub required checks" says before the state is computed. The summary MUST be `none` without checks, else `failure` if any check failed, else `pending` if any is pending, else `success`.

#### Scenario: Head without checks or statuses
- **WHEN** the head has no check runs, its combined status answers `state` `pending` with no statuses, and the base branch requires no check
- **THEN** the summary is `none` and lists no checks

### Requirement: GitHub pull requests
The adapter SHALL create, update, read (with every page of its comments) and close a pull request, writing the body with the marker line on create and on every update that sets a body. A pull request with a merge time SHALL read as `merged` with `merge_commit_sha` as its merge commit; the `merge_commit_sha` GitHub gives an unmerged pull request MUST be ignored. A pull request whose `head.repo` is null or is not its `base.repo` SHALL read with `fromFork: true`. Creating a pull request when one already exists for the head MUST fail with `conflict`.

#### Scenario: Pull request comment and close
- **WHEN** a comment `C` is added to pull request 9 and the pull request is then closed
- **THEN** the comment is sent to `/issues/9/comments` with the marker line, a blank line and `C`, and the close sends `state` `closed` to `/pulls/9`

#### Scenario: Update without body keeps the body untouched
- **WHEN** a pull request is updated with only a title
- **THEN** the update request carries no `body` field

#### Scenario: Merged state
- **WHEN** a pull request is read whose answer is `closed` with `merged_at` set and `merge_commit_sha` `def`
- **THEN** its state is `merged` and its merge commit is `def`

#### Scenario: Pull request from a fork
- **WHEN** three pull requests are read whose `head.repo` is the base repository, another repository, and null
- **THEN** the second and third have `fromFork: true` and the first has no such mark

#### Scenario: Test merge commit is ignored
- **WHEN** an open pull request is read whose answer has `merge_commit_sha` `tmp`
- **THEN** it has no merge commit

#### Scenario: Duplicate pull request
- **WHEN** a pull request is created and GitHub answers 422 with a message that a pull request already exists
- **THEN** the call fails with `conflict`
