# forge-gitea Specification

## Purpose

TBD

## Requirements

### Requirement: Gitea forge per connection
`@livespec/forge` SHALL provide a Gitea adapter of `ForgePort` built for one connected Gitea account, with that connection's marker line. It MUST call the Gitea REST API under the connection's stored base URL followed by `/api/v1`, never a URL derived from the connection reference.

#### Scenario: Base URL with a port
- **WHEN** the adapter of `gitea:git.example:3000:work` (base URL `https://git.example:3000`) lists the open issues of `git.example:3000/acme/app`
- **THEN** the request goes to `https://git.example:3000/api/v1/repos/acme/app/issues`

#### Scenario: Base URL with a path prefix
- **WHEN** the adapter of a connection with base URL `https://example.org/gitea` reads issue 5 of `acme/app`
- **THEN** the request goes to `https://example.org/gitea/api/v1/repos/acme/app/issues/5`

### Requirement: Gitea forge factory
The composition root SHALL offer a factory that builds the Gitea adapter for a connection with the marker line of `forge-accounts` › Marker line. The factory MUST refuse a connection that is not a Gitea connection, or that has no base URL, with `invalid`.

#### Scenario: Factory builds the adapter with the marker
- **WHEN** the factory builds the forge of `gitea:git.example:work` (user `dana`) and an issue is created with body `B`
- **THEN** the body sent is `🤖 Written by the livespec agent on behalf of @dana.`, a blank line and `B`

#### Scenario: Factory refuses a GitHub connection
- **WHEN** the factory is asked for the forge of `github:github.com:bob`
- **THEN** the result is an error with code `invalid`

#### Scenario: Factory refuses a connection without base URL
- **WHEN** the factory is asked for the forge of a Gitea connection that has no base URL
- **THEN** the result is an error with code `invalid`

### Requirement: Gitea forge contract
The Gitea adapter SHALL pass the shared `ForgePort` contract suite (`describeForgeContract`) replayed offline from recorded Gitea exchanges, with no contract test skipped. The recorded exchanges MUST be re-recordable by an opt-in record mode against a disposable local Gitea server; re-recording is a manual step and is not part of the offline test run.

#### Scenario: Contract suite passes on recorded exchanges
- **WHEN** the test suite runs without network access
- **THEN** every `describeForgeContract` test runs and passes against the Gitea adapter replaying the recorded exchanges

#### Scenario: Unrecorded request fails the replay
- **WHEN** the adapter sends a request that matches no recorded exchange during replay
- **THEN** the request fails the test with the request's method and path

### Requirement: Recorded Gitea exchanges hold no secret
Recorded Gitea exchanges MUST NOT contain any request header, any token value or any e-mail address other than `redacted@example.invalid`. Every token known to the recording session SHALL be replaced by `***` before the exchanges are written.

#### Scenario: Fixtures contain no secret
- **WHEN** every recorded Gitea fixture file is scanned
- **THEN** none contains an `Authorization` header, the recording token, or an e-mail address other than `redacted@example.invalid`

#### Scenario: Recorder scrubs a token echoed in a body
- **WHEN** a recorded Gitea response body contains the token used for the request
- **THEN** the written exchange shows `***` in its place

### Requirement: Gitea token per request
The adapter SHALL take the connection's token from the `forge-accounts` token source for every request and send it only as the `Authorization: token <token>` header to the connection's base URL. On an answer 401, it MUST read a fresh token once and repeat the request once. A second 401 SHALL fail with `unauthorized`, and a failed token read MUST fail with the code of that read and send no request.

#### Scenario: Rejected token is re-read once
- **WHEN** a request is answered 401, a fresh token is read, and the repeated request is answered 200
- **THEN** the call succeeds and the fresh token was read once

#### Scenario: Token still rejected
- **WHEN** a request and its repeat are both answered 401
- **THEN** the call fails with `unauthorized` and the request was sent twice

#### Scenario: tea login removed
- **WHEN** the token source fails with `not-found` because the tea login was removed
- **THEN** the call fails with `not-found` and no request is sent

### Requirement: Gitea bounded repeats
Within one request, the token re-read and the rate-limit repeat SHALL each happen at most once, so a request MUST be sent at most three times.

#### Scenario: Token re-read and rate limit in one request
- **WHEN** a request is answered 401, its repeat with a fresh token is answered 429 with `retry-after: 1`, and the third send is answered 200
- **THEN** the call succeeds and the request was sent three times

### Requirement: Gitea rate limits
On an answer 429, or 403 with `x-ratelimit-remaining: 0` or a `retry-after` header, the adapter SHALL compute the wait from a numeric `retry-after` (seconds), else from `x-ratelimit-reset` and the `Clock`, else 60 seconds; a header that does not parse as a number MUST be ignored and a negative wait SHALL count as 0. When the wait is at most 10 seconds it MUST wait and repeat the request once; otherwise, or when the repeat is rate-limited again, the call SHALL fail with `rate-limited`.

#### Scenario: Short limit is waited out
- **WHEN** a request is answered 429 with `retry-after: 3` and the repeat is answered 200
- **THEN** the call succeeds after one wait of 3 seconds

#### Scenario: Long limit fails at once
- **WHEN** a request is answered 429 without rate-limit headers
- **THEN** the call fails with `rate-limited` without waiting and the request was sent once

#### Scenario: Exhausted quota with a passed reset
- **WHEN** a request is answered 403 with `x-ratelimit-remaining: 0` and `x-ratelimit-reset` before the clock's time, and the repeat is answered 200
- **THEN** the call succeeds after a wait of 0 seconds

#### Scenario: Repeat still limited
- **WHEN** a request and its repeat are both answered 429 with `retry-after: 1`
- **THEN** the call fails with `rate-limited` and the request was sent twice

### Requirement: Gitea pagination
The adapter SHALL read a list page by page with `page` and `limit=50` on the connection's base URL, continue only while the answer's `Link` header names a `rel="next"` page, and MUST NOT request the URL given in the `Link` header. Issue comments SHALL be read with one request, because Gitea does not paginate them.

#### Scenario: Next page stays on the base URL
- **WHEN** the first page of open issues is answered with a `Link` header whose `rel="next"` URL is on `https://other.example`
- **THEN** the second request goes to the connection's base URL with `page=2`, and no request goes to `https://other.example`

### Requirement: Gitea page cap
A paginated read SHALL stop after 10 pages (at most 500 items). Repository and open-issue lists SHALL end at the cap; a list whose completeness matters (labels, commit statuses) MUST fail with `unavailable` instead.

#### Scenario: Open issues are capped
- **WHEN** the open issues are answered in eleven pages, each with a `rel="next"` link
- **THEN** ten pages are requested and the list holds their issues

#### Scenario: Labels beyond the cap
- **WHEN** a label is added and the repository labels are answered in eleven pages, each with a `rel="next"` link
- **THEN** the call fails with `unavailable` and no label is added

#### Scenario: Statuses beyond the cap
- **WHEN** a head's commit statuses are answered in eleven pages, each with a `rel="next"` link
- **THEN** the check summary fails with `unavailable`

### Requirement: Gitea failure mapping
The adapter SHALL map Gitea answers to `ForgeErrorCode`s: no answer, a timeout of 30 seconds, a redirect, an answer body that is not JSON where JSON is expected, or an answer ≥ 500 to `unavailable`; 403 without a rate limit to `unauthorized`; 404 and 410 to `not-found`; 405 and 409 to `conflict`; 422 and any other non-2xx to `invalid`, except where an operation's requirement says otherwise. A failure message MUST NOT contain a token.

#### Scenario: Server error is unavailable
- **WHEN** Gitea answers 502
- **THEN** the call fails with `unavailable`

#### Scenario: Timeout is unavailable
- **WHEN** Gitea does not answer within 30 seconds
- **THEN** the request is aborted and the call fails with `unavailable`

#### Scenario: Answer that is not JSON is unavailable
- **WHEN** Gitea answers 200 with a body that is not JSON
- **THEN** the call fails with `unavailable`

#### Scenario: Missing permission is unauthorized
- **WHEN** Gitea answers 403 without rate-limit headers
- **THEN** the call fails with `unauthorized`

#### Scenario: Redirect is not followed
- **WHEN** Gitea answers 301 for a renamed repository
- **THEN** the call fails with `unavailable` and no request goes to the new location

#### Scenario: Message carries no token
- **WHEN** Gitea answers 422 with a `message` containing the token
- **THEN** the failure message shows `***` in place of the token

### Requirement: Gitea repository list
The adapter SHALL list the repositories the account can reach from `/user/repos`, with the connection's host as the `RepoRef` host and the default branch, visibility and permissions of each repository. `permissions.push` SHALL be the repository's `permissions.push`; `permissions.issues` SHALL be `true` when the repository has `has_issues` `true` and its `permissions.push` or `permissions.admin` is `true`. A repository answer without `permissions` SHALL be listed with both permissions `false`.

#### Scenario: Repositories span pages
- **WHEN** the repositories are answered in two pages, the first with a `rel="next"` link
- **THEN** the list holds the repositories of both pages, each with host `git.example:3000` for the connection `gitea:git.example:3000:work`, its default branch and whether it is private

#### Scenario: Repository list is capped
- **WHEN** the repositories are answered in eleven pages, each with a `rel="next"` link
- **THEN** ten pages are requested and the list holds their repositories

#### Scenario: Permissions are mapped
- **WHEN** `/user/repos` answers `acme/api` with `has_issues` `true` and `permissions` `{ push: true }`, `acme/wiki` with `has_issues` `false` and `{ push: true }`, and `acme/site` with `has_issues` `true` and `{ push: false, admin: false, pull: true }`
- **THEN** `acme/api` has push and issues `true`, `acme/wiki` has push `true` and issues `false`, and `acme/site` has both `false`

#### Scenario: Missing permissions object
- **WHEN** a repository in the answer has no `permissions` field
- **THEN** it is listed with push and issues `false`

### Requirement: Gitea issue reads
The adapter SHALL list a repository's open issues, search open and closed issues with exactly one request per call (at most 50 hits, issues of that repository only), and read an issue with all its comments. The open items list SHALL keep the items with a non-null `pull_request` field as kind `pull-request`, and the items search SHALL send one request without the `type` filter. Pull requests MUST NOT appear in issue lists or issue searches, and reading a pull request's number as an issue SHALL fail with `not-found`.

#### Scenario: Pull requests are dropped from the list
- **WHEN** the open-issues answer contains an item with a non-null `pull_request` field
- **THEN** that item is not in the list

#### Scenario: Search is one request
- **WHEN** issues of `acme/app` are searched for `login`
- **THEN** exactly one request is sent, to `/repos/acme/app/issues` with `q=login`, `state=all`, `type=issues` and `limit=50`

#### Scenario: Pull request read as issue
- **WHEN** an issue is read whose answer has a non-null `pull_request` field
- **THEN** the call fails with `not-found`

#### Scenario: Open items keep pull requests
- **WHEN** the open-issues answer holds an issue and an item with a non-null `pull_request` field, and the open items are listed
- **THEN** the list holds both, the second with kind `pull-request`

#### Scenario: Merged pull request state
- **WHEN** an items search hit has a `pull_request` field with `merged` true
- **THEN** its state is `merged`

#### Scenario: Items search is one request
- **WHEN** items of `acme/app` are searched for `login`
- **THEN** exactly one request is sent, to `/repos/acme/app/issues` with `q=login`, `state=all` and `limit=50` and no `type`

### Requirement: Gitea labels
The adapter SHALL resolve label names to the repository's label ids and create every named label that does not exist yet, with color `#ededed`, before creating an issue with labels or adding labels to an issue. A `ForgeLabel` color (`rrggbb`, with or without a leading `#`) SHALL be sent to Gitea as `#rrggbb`. Ensuring an absent label MUST create it with its color and description; ensuring a label that already exists MUST succeed, create no second label and leave the existing one unchanged.

#### Scenario: Missing label is created on add
- **WHEN** label `livespec:x` is added to issue 4 and the repository has no label of that name
- **THEN** the label is created with color `#ededed` and its id is sent to `/issues/4/labels`

#### Scenario: Absent label is ensured
- **WHEN** label `livespec:x` with color `c0ffee` and description `D` is ensured and the repository has no label of that name
- **THEN** one create request is sent with name `livespec:x`, color `#c0ffee` and description `D`

#### Scenario: Existing label is ensured
- **WHEN** label `livespec:x` is ensured and the repository already has a label of that name
- **THEN** the call succeeds and no create request is sent

#### Scenario: Labels sent as ids on create
- **WHEN** an issue is created with label `bug` whose id is 7
- **THEN** the create request carries `labels` `[7]`

### Requirement: Gitea label removal
Removing a label the issue does not carry SHALL succeed when the issue exists and MUST fail with `not-found` when it does not.

#### Scenario: Removing an absent label
- **WHEN** label `livespec:x` is removed from an existing issue that does not carry it
- **THEN** the call succeeds and no delete request is sent

#### Scenario: Removing a label from an unknown issue
- **WHEN** a label is removed from an issue that Gitea answers 404 for
- **THEN** the call fails with `not-found`

### Requirement: Gitea issue writes
The adapter SHALL write every issue body and comment with the marker line, on an issue or a pull request number. Closing MUST fail with `not-found` for a pull request number and SHALL never close a pull request.

#### Scenario: Comment carries the marker
- **WHEN** a comment `C` is added to issue 4
- **THEN** the body sent to `/issues/4/comments` is the marker line, a blank line and `C`

#### Scenario: Pull request comment and close
- **WHEN** a comment `C` is added to pull request 9 and the pull request is then closed
- **THEN** the comment is sent to `/issues/9/comments` with the marker line, a blank line and `C`, and the close sends `state` `closed` to `/pulls/9`

#### Scenario: Close refuses a pull request
- **WHEN** an issue number that belongs to a pull request is closed
- **THEN** the call fails with `not-found` and no update request is sent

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

### Requirement: Gitea squash merge
The adapter SHALL read the pull request before merging and MUST fail with `conflict`, without sending a merge request, when it is not open or its head is not the expected head sha. Otherwise it SHALL squash-merge it with the given title and message, guarded by the expected head sha, then read the pull request again and return its merge commit sha; a read without a merge commit sha MUST fail with `unavailable`. A merge request answered 405 or 409 MUST fail with `conflict`.

#### Scenario: Merge request is a guarded squash
- **WHEN** an open pull request whose head is `abc` is squash-merged with expected head `abc`, title `T` and message `M`
- **THEN** the merge request is `POST /pulls/<n>/merge` with `do` `squash`, `head_commit_id` `abc`, `merge_title_field` `T` and `merge_message_field` `M`

#### Scenario: Merge returns the commit read back
- **WHEN** the merge request is answered 200 and the pull request then reads `merge_commit_sha` `def`
- **THEN** the result's sha is `def`

#### Scenario: Merge commit missing after merging
- **WHEN** the merge request is answered 200 and the pull request then reads without `merge_commit_sha`
- **THEN** the call fails with `unavailable`

#### Scenario: Expected head differs before merging
- **WHEN** an open pull request whose head is `abc` is squash-merged with expected head `not-the-head`
- **THEN** the call fails with `conflict` and no merge request is sent

#### Scenario: Already merged pull request
- **WHEN** a pull request whose read answers `merged` true is squash-merged
- **THEN** the call fails with `conflict` and no merge request is sent

#### Scenario: Not mergeable
- **WHEN** Gitea answers 405 to the merge request
- **THEN** the call fails with `conflict`

#### Scenario: Head moved
- **WHEN** Gitea answers 409 to the merge request
- **THEN** the call fails with `conflict`

### Requirement: Gitea forge telemetry
Every adapter operation SHALL run in a span named `forge.gitea.<operation>` with the host and repository as attributes and the failure code recorded on a refused result. Logs and spans MUST NOT contain a token, a request header or a request or response body.

#### Scenario: Refused call is recorded on its span
- **WHEN** reading an unknown issue fails with `not-found`
- **THEN** the span `forge.gitea.getIssue` carries `error.code` `not-found`

#### Scenario: Logs carry no token
- **WHEN** a request is answered 401 twice and the call fails
- **THEN** no log record contains the token

### Requirement: Gitea items by number
The adapter SHALL read items by number with one issue request per distinct number, at most 5 at the same time, without reading comments. When a number is answered 404, the adapter SHALL read the repository once: when the repository exists the number SHALL be left out, otherwise the call MUST fail with `not-found`. Any other failed request MUST fail the call.

#### Scenario: One request per item
- **WHEN** numbers 12 and 30 are read and both exist
- **THEN** exactly two requests are sent, to `/repos/<owner>/<name>/issues/12` and `/repos/<owner>/<name>/issues/30`, and the answer holds an issue and a pull request

#### Scenario: Unknown number
- **WHEN** numbers 12, 998 and 999 are read, the last two are answered 404 and the repository exists
- **THEN** the call succeeds with item 12 only and the repository was read once

#### Scenario: Lost repository
- **WHEN** number 12 is answered 404 and so is the repository
- **THEN** the call fails with `not-found`

#### Scenario: Requests in flight are limited
- **WHEN** 12 numbers are read
- **THEN** at no moment are more than 5 requests in flight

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
