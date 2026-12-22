## MODIFIED Requirements

### Requirement: Release binaries
The project SHALL publish `pi-acp` release archives, each with a SHA-256 checksum, for `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-unknown-linux-musl` and `aarch64-unknown-linux-musl`. Each archive MUST also hold `pi-acp-pig-bridge` built for the same target next to `pi-acp`. The Linux binaries MUST be statically linked and MUST run on a system with no libc. Only a pushed `pi-acp-v*` tag SHALL start a release, and the release MUST NOT re-run lint or tests. Before any build, a preflight job MUST check that the tag matches `pi-acp-v<major>.<minor>.<patch>` with an optional `-<pre-release>` suffix, that the tagged commit is an ancestor of `origin/main`, that the tag version equals the `pi-acp` crate version, and that the latest completed `e2e-ok` check run on the tagged commit succeeded; a tag with a pre-release suffix SHALL publish a pre-release. Publishing MUST create the release as a draft with every archive attached and then publish it in the same job, and MUST fail without changes when a release for the tag already exists. Two release runs for the same tag MUST NOT run at once, and a running release MUST NOT be cancelled by a later one.

#### Scenario: Tagged release
- **WHEN** a tag `pi-acp-v<version>` is pushed
- **THEN** the GitHub release for that tag carries four `.tar.gz` archives and their `.sha256` files, each archive holds `pi-acp` and `pi-acp-pig-bridge`, each Linux `pi-acp` answers `--version` on an image with no libc, and each Linux bridge is a statically linked executable

#### Scenario: Preflight rejects an unverified commit
- **WHEN** the tagged commit is not on `origin/main`, its tag version differs from the crate version, the tag does not match the pattern, or `e2e-ok` on it is missing or not `success`
- **THEN** the preflight job fails, naming the failed check, and no build job runs

#### Scenario: Pre-release tag
- **WHEN** a tag `pi-acp-v<major>.<minor>.<patch>-rc.<n>` passes preflight
- **THEN** the release is published marked as a pre-release

#### Scenario: Existing release is not touched
- **WHEN** a release for the pushed tag already exists
- **THEN** the publish job fails and the existing release is unchanged

#### Scenario: Release workflow shape
- **WHEN** `task test:unit` runs
- **THEN** a repository test asserts that the release triggers only on `pi-acp-v*` tags, has non-cancelling concurrency keyed by the ref, that every build job needs the preflight, that the preflight script checks the tag pattern, ancestry of `origin/main`, crate version and `e2e-ok`, and that publish creates a draft before publishing it
