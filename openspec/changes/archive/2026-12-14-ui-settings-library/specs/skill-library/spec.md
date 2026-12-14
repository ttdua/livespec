## MODIFIED Requirements

### Requirement: Allowed source locations
A `git` URL MUST parse as a URL without user or password, with a scheme from the allowed schemes (`https:` by default); its ref MUST be a valid git ref name not starting with `-`; a `folder` path MUST be absolute. When the fetcher is given allowed folder roots, a `folder` path MUST, after resolving symbolic links, be one of the resolved roots or inside one; the built application SHALL give the user's home directory as the only root (the dev server MAY add fixture folders). Anything else fails with `invalid-source` before fetching. Tests MAY allow `file:` and MAY omit the folder roots.

#### Scenario: Non-https URL is refused
- **WHEN** a `git` source with URL `http://example.com/s.git` or `file:///tmp/s` is imported with the default allowed schemes
- **THEN** the import fails with `invalid-source` and nothing is fetched

#### Scenario: Option-like ref is refused
- **WHEN** a `git` source is imported with ref `--upload-pack=touch /tmp/x`
- **THEN** the import fails with `invalid-source` and no git command runs

#### Scenario: Relative folder is refused
- **WHEN** a `folder` source with path `skills/mine` is imported
- **THEN** the import fails with `invalid-source`

#### Scenario: Folder outside the roots is refused
- **WHEN** the fetcher's folder roots are `[<home>]` and a `folder` source at `/etc` is imported
- **THEN** the import fails with `invalid-source` and nothing is read

#### Scenario: Link out of the roots is refused
- **WHEN** the fetcher's folder roots are `[<home>]` and `<home>/link` is a symbolic link to a folder outside `<home>` holding a skill, and `<home>/link` is imported
- **THEN** the import fails with `invalid-source`

#### Scenario: Folder inside the roots is imported
- **WHEN** the fetcher's folder roots are `[<home>]` and a folder under `<home>` holding skill `a` is imported
- **THEN** skill `a` is imported

#### Scenario: Fetch failures are named
- **WHEN** a folder source whose path does not exist, a `git` source whose repository does not exist, a `git` source with a ref the repository does not have, and a folder holding more than 30 MiB are imported
- **THEN** the imports fail with `not-found`, `unreachable`, `not-found` and `too-large` respectively, and the library has no source

## ADDED Requirements

### Requirement: Every skill's versions in one read
The library SHALL return the versions of every skill in one read, grouped by skill name, each list ordered by version number ascending as `listVersions` orders it, using one query whatever the number of skills; a library without skills returns an empty result.

#### Scenario: Versions of every skill
- **WHEN** skill `a` has versions 1 and 2 and skill `b` has version 1, and every skill's versions are read through a Kysely instance whose log hook counts executed queries
- **THEN** the result maps `a` to versions 1 and 2 and `b` to version 1, and the read issued one query
