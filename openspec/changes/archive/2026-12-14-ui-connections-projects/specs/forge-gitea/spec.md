## MODIFIED Requirements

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
