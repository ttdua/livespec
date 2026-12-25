# forge-github Specification

## Purpose

TBD

## Requirements

### Requirement: GitHub forge per connection
`@livespec/forge` SHALL provide a GitHub adapter of `ForgePort` built for one connected GitHub account, with that connection's marker line. It MUST call the GitHub REST API of the connection's host: `https://api.github.com` for `github.com` and `https://<host>/api/v3` for any other host.

#### Scenario: github.com uses the public API
- **WHEN** the adapter of `github:github.com:bob` lists the open issues of `github.com/acme/app`
- **THEN** the request goes to `https://api.github.com/repos/acme/app/issues`

#### Scenario: Enterprise host uses its API root
- **WHEN** the adapter of `github:ghe.example:bob` lists the open issues of `ghe.example/acme/app`
- **THEN** the request goes to `https://ghe.example/api/v3/repos/acme/app/issues`

### Requirement: GitHub forge factory
The composition root SHALL offer a factory that builds the GitHub adapter for a connection with the marker line of `forge-accounts` › Marker line. The factory MUST refuse a connection that is not a GitHub connection with `invalid`.

#### Scenario: Factory builds the adapter with the marker
- **WHEN** the factory builds the forge of `github:github.com:bob` and an issue is created with body `B`
- **THEN** the body sent is `🤖 Written by the livespec agent on behalf of @bob.`, a blank line and `B`

#### Scenario: Factory refuses a Gitea connection
- **WHEN** the factory is asked for the forge of `gitea:git.example:work`
- **THEN** the result is an error with code `invalid`

### Requirement: GitHub forge contract
The GitHub adapter SHALL pass the shared `ForgePort` contract suite (`describeForgeContract`) replayed offline from recorded GitHub exchanges, with no contract test skipped. The recorded exchanges MUST be re-recordable against a sandbox repository by an opt-in record mode; re-recording is a manual step and is not part of the offline test run.

#### Scenario: Contract suite passes on recorded exchanges
- **WHEN** the test suite runs without network access
- **THEN** every `describeForgeContract` test runs and passes against the GitHub adapter replaying the recorded exchanges

#### Scenario: Unrecorded request fails the replay
- **WHEN** the adapter sends a request that matches no recorded exchange during replay
- **THEN** the request fails the test with the request's method and path

### Requirement: Recorded exchanges hold no token
Recorded exchanges MUST NOT contain any request header or any token value. Every token known to the recording session SHALL be removed from the response bodies before they are written.

#### Scenario: Fixtures contain no token
- **WHEN** every recorded fixture file is scanned
- **THEN** none contains an `Authorization` header or a string starting with `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_` or `github_pat_`

#### Scenario: Recorder scrubs a token echoed in a body
- **WHEN** a recorded response body contains the token used for the request
- **THEN** the written exchange shows `***` in its place

### Requirement: Token per request
The adapter SHALL take the connection's token from the `forge-accounts` token source for every request and send it only as the `Authorization` header to the API root of the connection's host. On an answer 401, it MUST read a fresh token once and repeat the request once. A second 401 SHALL fail with `unauthorized`, and a failed token read MUST fail with the code of that read.

#### Scenario: Rejected token is re-read once
- **WHEN** a request is answered 401, a fresh token is read, and the repeated request is answered 200
- **THEN** the call succeeds and the fresh token was read once

#### Scenario: Token still rejected
- **WHEN** a request and its repeat are both answered 401
- **THEN** the call fails with `unauthorized` and the request was sent twice

#### Scenario: Token read fails
- **WHEN** the token source fails with `unauthorized` for the connection
- **THEN** the call fails with `unauthorized` and no request is sent

### Requirement: Bounded repeats
Within one request, the token re-read and the rate-limit repeat (GitHub rate limits) SHALL each happen at most once, so a request MUST be sent at most three times.

#### Scenario: Token re-read and rate limit in one request
- **WHEN** a request is answered 401, its repeat with a fresh token is answered 429 with `retry-after: 1`, and the third send is answered 200
- **THEN** the call succeeds and the request was sent three times

### Requirement: Same-origin pagination
The adapter SHALL follow a `Link: rel="next"` page only on the origin of the API root, so the token never goes to another origin.

#### Scenario: Next page on another origin is not followed
- **WHEN** a list answer's `Link` header names a next page on another origin than the API root
- **THEN** that page is not requested and the call fails with `unavailable`

### Requirement: GitHub failure mapping
The adapter SHALL map GitHub answers to `ForgeErrorCode`s: no answer, a timeout of 30 seconds, a redirect, an answer body that is not JSON where JSON is expected, or an answer ≥ 500 to `unavailable`; 403 without a rate limit to `unauthorized`; 404 and 410 to `not-found`; 405 and 409 to `conflict`; 422 and any other non-2xx to `invalid`, except where an operation's requirement says otherwise. A failure message MUST NOT contain a token.

#### Scenario: Server error is unavailable
- **WHEN** GitHub answers 502
- **THEN** the call fails with `unavailable`

#### Scenario: Timeout is unavailable
- **WHEN** GitHub does not answer within 30 seconds
- **THEN** the request is aborted and the call fails with `unavailable`

#### Scenario: Answer that is not JSON is unavailable
- **WHEN** GitHub answers 200 with a body that is not JSON
- **THEN** the call fails with `unavailable`

#### Scenario: Missing permission is unauthorized
- **WHEN** GitHub answers 403 with `x-ratelimit-remaining` above `0` and no `retry-after`
- **THEN** the call fails with `unauthorized`

#### Scenario: Redirect is not followed
- **WHEN** GitHub answers 301 for a renamed repository
- **THEN** the call fails with `unavailable` and no request goes to the new location

#### Scenario: Message carries no token
- **WHEN** GitHub answers 422 with a `message` containing the token
- **THEN** the failure message shows `***` in place of the token

### Requirement: GitHub rate limits
On an answer 429, or 403 with `x-ratelimit-remaining: 0` or a `retry-after` header, the adapter SHALL compute the wait from a numeric `retry-after` (seconds), else from `x-ratelimit-reset` and the `Clock`, else 60 seconds; a header that does not parse as a number MUST be ignored, and a negative wait SHALL count as 0. When the wait is at most 10 seconds it MUST wait and repeat the request once; otherwise, or when the repeat is rate-limited again, the call SHALL fail with `rate-limited`.

#### Scenario: Short limit is waited out
- **WHEN** a request is answered 429 with `retry-after: 3` and the repeat is answered 200
- **THEN** the call succeeds after one wait of 3 seconds

#### Scenario: Long limit fails at once
- **WHEN** a request is answered 403 with `x-ratelimit-remaining: 0` and `x-ratelimit-reset` 15 minutes after the clock's time
- **THEN** the call fails with `rate-limited` without waiting and the request was sent once

#### Scenario: Reset already passed
- **WHEN** a request is answered 403 with `x-ratelimit-remaining: 0` and `x-ratelimit-reset` before the clock's time, and the repeat is answered 200
- **THEN** the call succeeds after a wait of 0 seconds

#### Scenario: Repeat still limited
- **WHEN** a request and its repeat are both answered 429 with `retry-after: 1`
- **THEN** the call fails with `rate-limited` and the request was sent twice

### Requirement: GitHub repository list
The adapter SHALL list the repositories the account can reach from `GET /user/repos`, at most 10 pages of 100, with the connection's host as the `RepoRef` host and the default branch, visibility and permissions of each repository. `permissions.push` SHALL be the repository's `permissions.push`; `permissions.issues` SHALL be `true` when its `permissions.push` or `permissions.triage` is `true`. A repository answer without `permissions` SHALL be listed with both permissions `false`.

#### Scenario: Repositories span pages
- **WHEN** the repositories are answered in two pages linked by `Link: rel="next"`
- **THEN** the list holds the repositories of both pages, each with host `github.com` for the connection `github:github.com:bob`, its default branch and whether it is private

#### Scenario: Repository list is capped
- **WHEN** the repositories are answered in eleven linked pages
- **THEN** ten pages are requested and the list holds their repositories

#### Scenario: Permissions are mapped
- **WHEN** `/user/repos` answers `acme/api` with `permissions` `{ push: true, triage: true }`, `acme/docs` with `{ push: false, triage: true }` and `acme/site` with `{ push: false, triage: false, pull: true }`
- **THEN** `acme/api` has push and issues `true`, `acme/docs` has push `false` and issues `true`, and `acme/site` has both `false`

#### Scenario: Missing permissions object
- **WHEN** a repository in the answer has no `permissions` field
- **THEN** it is listed with push and issues `false`

### Requirement: GitHub issue reads
The adapter SHALL list a repository's open issues from at most 10 pages of 100 (the list ends at the cap), search issues with exactly one search request per call (at most 50 hits, issues of that repository only), and read an issue with every page of its comments; when the comments exceed 10 pages the read MUST fail with `unavailable` rather than return a partial list. The open items list SHALL read the same pages and keep the items that have a `pull_request` field as kind `pull-request`, and the items search SHALL send two search requests, one with `is:issue` and one with `is:pull-request` (GitHub refuses a search with neither), and merge them by number, at most 50 hits. Pull requests MUST NOT appear in issue lists or issue searches, and reading a pull request's number as an issue SHALL fail with `not-found`.

#### Scenario: Open issues span pages
- **WHEN** the open issues are answered in two pages linked by `Link: rel="next"`
- **THEN** the list holds the issues of both pages

#### Scenario: Pull requests are dropped from the list
- **WHEN** the open-issues answer contains an item with a `pull_request` field
- **THEN** that item is not in the list

#### Scenario: Search is one request
- **WHEN** issues are searched for `login`
- **THEN** exactly one request is sent, to `/search/issues` with the query `login repo:<owner>/<name> is:issue`

#### Scenario: Pull request read as issue
- **WHEN** an issue is read whose answer has a `pull_request` field
- **THEN** the call fails with `not-found`

#### Scenario: Open items keep pull requests
- **WHEN** the open-issues answer holds an issue and an item with a `pull_request` field, and the open items are listed
- **THEN** the list holds both, the second with kind `pull-request`

#### Scenario: Merged pull request state
- **WHEN** an items search hit is a closed pull request with a `merged_at` value
- **THEN** its state is `merged`

#### Scenario: Items search covers both kinds
- **WHEN** items are searched for `login`
- **THEN** exactly two requests are sent to `/search/issues`, with the queries `login repo:<owner>/<name> is:issue` and `login repo:<owner>/<name> is:pull-request`, and the result holds the hits of both with their kinds

### Requirement: GitHub issue writes
The adapter SHALL write every issue body and comment with the marker line, on an issue or a pull request number, and send the labels of a new issue in its create request. Ensuring a label that already exists MUST succeed and leave that label unchanged. Removing a label the issue does not carry SHALL succeed when the issue exists and MUST fail with `not-found` when it does not. Closing MUST fail with `not-found` for a pull request number and SHALL never close a pull request.

#### Scenario: Existing label is ensured
- **WHEN** a label is ensured and GitHub answers 422 with error code `already_exists`
- **THEN** the call succeeds and no update request is sent

#### Scenario: Removing an absent label
- **WHEN** a label is removed, GitHub answers 404, and the issue exists
- **THEN** the call succeeds

#### Scenario: Removing a label from an unknown issue
- **WHEN** a label is removed, GitHub answers 404, and reading the issue answers 404
- **THEN** the call fails with `not-found`

#### Scenario: Close refuses a pull request
- **WHEN** an issue number that belongs to a pull request is closed
- **THEN** the call fails with `not-found` and no update request is sent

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

### Requirement: GitHub check summary
The adapter SHALL summarise the checks of a pull request's head commit from every page of its check runs and from the statuses of its combined commit status (one request of up to 100 statuses); the combined `state` field MUST be ignored. When the check runs exceed 10 pages the call MUST fail with `unavailable` rather than summarise a partial list. Required checks without a report SHALL be listed as "GitHub required checks" says before the state is computed. The summary MUST be `none` without checks, else `failure` if any check failed, else `pending` if any is pending, else `success`.

#### Scenario: Head without checks or statuses
- **WHEN** the head has no check runs, its combined status answers `state` `pending` with no statuses, and the base branch requires no check
- **THEN** the summary is `none` and lists no checks

### Requirement: GitHub check states
A check run not completed SHALL count as `pending`; a completed run with conclusion `success`, `neutral` or `skipped` as `success`; any other conclusion MUST count as `failure`. A commit status `pending`, `success`, `failure` or `error` SHALL count as `pending`, `success`, `failure` and `failure`.

#### Scenario: Running check is pending
- **WHEN** the head has one completed successful run and one run `in_progress`
- **THEN** the summary is `pending` and lists both checks

#### Scenario: Failed status fails the summary
- **WHEN** the head has one successful run and one commit status `error`
- **THEN** the summary is `failure`

#### Scenario: Skipped run counts as success
- **WHEN** the head has only one completed run with conclusion `skipped`
- **THEN** the summary is `success`

### Requirement: GitHub squash merge
The adapter SHALL read the pull request before merging and MUST fail with `conflict`, without sending a merge request, when it is not open or its head is not the expected head sha. Otherwise it SHALL squash-merge it with the given title and message, guarded by the expected head sha, and return the merge commit sha from the answer's `sha`. A merge request answered 405 (not mergeable) or 409 (head moved) MUST fail with `conflict`.

#### Scenario: Merge request is a guarded squash
- **WHEN** an open pull request whose head is `abc` is squash-merged with expected head `abc`, title `T` and message `M`
- **THEN** the merge request is `PUT /pulls/<n>/merge` with `merge_method` `squash`, `sha` `abc`, `commit_title` `T` and `commit_message` `M`

#### Scenario: Already merged pull request
- **WHEN** a pull request whose read answers `closed` with `merged_at` set is squash-merged
- **THEN** the call fails with `conflict` and no merge request is sent

#### Scenario: Expected head differs before merging
- **WHEN** an open pull request whose head is `abc` is squash-merged with expected head `not-the-head`
- **THEN** the call fails with `conflict` and no merge request is sent

#### Scenario: Not mergeable
- **WHEN** GitHub answers 405 to the merge request
- **THEN** the call fails with `conflict`

#### Scenario: Head moved
- **WHEN** GitHub answers 409 to the merge request
- **THEN** the call fails with `conflict`

#### Scenario: Merge returns the commit
- **WHEN** GitHub answers 200 with `sha` `def` to the merge request
- **THEN** the result's sha is `def`

### Requirement: GitHub forge telemetry
Every adapter operation SHALL run in a span named `forge.github.<operation>` with the host and repository as attributes and the failure code recorded on a refused result. Logs and spans MUST NOT contain a token, a request header or a request or response body.

#### Scenario: Refused call is recorded on its span
- **WHEN** reading an unknown issue fails with `not-found`
- **THEN** the span `forge.github.getIssue` carries `error.code` `not-found`

#### Scenario: Logs carry no token
- **WHEN** a request is answered 401 twice and the call fails
- **THEN** no log record contains the token

### Requirement: GitHub items by number
The adapter SHALL read items by number with GraphQL requests of at most 50 distinct numbers each, one after another, without reading comments. The endpoint SHALL be `https://api.github.com/graphql` for `github.com` and `https://<host>/api/graphql` for any other host. The requests SHALL follow the same token, retry, rate-limit, redirect and redaction rules as the REST requests.

#### Scenario: Many items in one request
- **WHEN** 50 numbers of `acme/app` are read
- **THEN** exactly one request is sent, a `POST` to `https://api.github.com/graphql`

#### Scenario: More than 50 items
- **WHEN** 51 distinct numbers are read
- **THEN** two requests are sent and the answer holds the items of both

#### Scenario: GitHub Enterprise endpoint
- **WHEN** items are read through a connection on `ghe.example`
- **THEN** the request goes to `https://ghe.example/api/graphql`

### Requirement: GitHub items answer with errors
In an answer with errors, a number reported as not found SHALL be left out; a repository reported as not found MUST fail the call with `not-found`, a rate limit error with `rate-limited` at once and without a wait, a permission error with `unauthorized` and any other error with `unavailable`.

#### Scenario: Unknown number next to known ones
- **WHEN** GitHub answers items 12 and 30 and a not-found error for number 999
- **THEN** the call succeeds with items 12 and 30

#### Scenario: GraphQL rate limit
- **WHEN** GitHub answers status 200 with an error of type `RATE_LIMITED`
- **THEN** the call fails with `rate-limited`

#### Scenario: Repository not found
- **WHEN** GitHub answers a not-found error for the repository
- **THEN** the call fails with `not-found`

#### Scenario: Other GraphQL errors
- **WHEN** GitHub answers an error of type `FORBIDDEN`, and in another call one of an unknown type
- **THEN** the first call fails with `unauthorized` and the second with `unavailable`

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
