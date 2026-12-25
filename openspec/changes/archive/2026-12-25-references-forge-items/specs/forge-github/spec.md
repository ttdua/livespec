## ADDED Requirements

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
