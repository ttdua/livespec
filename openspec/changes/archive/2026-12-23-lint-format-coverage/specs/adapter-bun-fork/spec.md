## ADDED Requirements

### Requirement: Vendored adapter package exempt from lint and format
The repository SHALL contain the workspace package `packages/adapter-bun`, named `@livespec/adapter-bun`, holding the source of `@sveltejs/adapter-bun` 1.0.4 together with the upstream MIT license file. Its `package.json` MUST declare `"license": "SEE LICENSE IN LICENSE.md"` and exact versions for its dependencies and peer dependencies. By owner decision the whole package is exempt from the repository lint and format checks, because it is a fork of an outside project; the exemption MUST be declared in the root `.oxlintrc.json` and `bunfig.toml`, and the package MUST NOT contain a lint or format configuration file of its own.

#### Scenario: Package is a workspace
- **WHEN** `bun install` completes
- **THEN** `@livespec/adapter-bun` is linked as a workspace and `apps/web` resolves it through a `workspace:` dependency

#### Scenario: Upstream license is kept
- **WHEN** `packages/adapter-bun` is listed
- **THEN** it contains the upstream MIT `LICENSE` file, and its README names that file as the license of the vendored code

#### Scenario: Vendored files are exempt
- **WHEN** a file under `packages/adapter-bun` contains a lint error and is not formatted, and `task lint:ts` and `task lint:format` run
- **THEN** neither reports that file

#### Scenario: Exemption is declared in the root configuration
- **WHEN** `task test:unit` runs
- **THEN** a repository test fails if `packages/adapter-bun` contains a lint or format configuration file, or if `.oxlintrc.json` or the `[fmt]` section of `bunfig.toml` does not list the package as ignored

## MODIFIED Requirements

### Requirement: Documented divergence from upstream
The package README SHALL list every change from upstream `@sveltejs/adapter-bun` 1.0.4, name the files each change touches, document the `entry` option and its contract, and give the steps to rebase the fork onto a newer upstream release. The diff against the pristine upstream files MUST be reproducible from the README alone.

#### Scenario: README documents the fork
- **WHEN** `packages/adapter-bun/README.md` is read
- **THEN** it names the upstream version, lists each changed file with its reason, documents the `entry` option, and gives numbered rebase steps

#### Scenario: Upstream diff is reproducible
- **WHEN** a contributor follows the README to diff `packages/adapter-bun` against the upstream 1.0.4 tarball identified by its integrity hash
- **THEN** the diff touches only the files the README lists, excluding the fork's tests, README and the type declaration of the virtual entry module

## REMOVED Requirements

### Requirement: Vendored adapter package

**Reason**: the owner exempts the fork from lint and format, because it comes from an outside project and is not modified for these rules. Replaced by *Vendored adapter package exempt from lint and format*, which replaces the scenario *Vendored files pass the gate* with *Vendored files are exempt*.

**Migration**: none; the package's name, license and versions are unchanged.
