## Why

Some production code escapes the quality gate without anyone having agreed to it. `.svelte` files are never format-checked, Rust production code may call `unwrap()` and `expect()` or switch a lint off, and a configuration file inside `packages/adapter-bun` skips six files while the spec claims the package passes. This change closes the gaps, and the exclusions that remain are named in the repository's own configuration and approved by the owner. Issue #277, part of #275.

## What Changes

**Component format**
- From: `bun fmt` finds an oxfmt configuration, follows oxfmt's defaults and skips `.svelte` files
- To: `bun fmt` reads the `[fmt]` section of `bunfig.toml`, formats `.svelte` files, and no oxfmt configuration file is left
- Reason: an unformatted component must fail `task lint:format`
- Impact: non-breaking; 117 files are formatted once (77 `.svelte`, 40 `.ts`)

**Component script lint**
- From: the spec says component scripts are linted, without saying that type-aware rules do not run there
- To: the spec states the limit and a test pins it; #302 tracks closing it
- Impact: none on behaviour

**Rust production code**
- From: `task lint:rust` refuses only warnings
- To: it also refuses `unwrap`, `expect` and any attribute that switches a lint off; test code stays free
- Impact: the pi-acp scrubber compiles its patterns when telemetry starts instead of panicking on first use

**`packages/adapter-bun`**
- From: the package must pass lint and format, but its own configuration skips six files
- To: the whole package is exempt from both, declared in the root configuration
- Reason: owner decision; it is a fork of an outside project and is not modified for these rules
- Impact: replaces the acceptance criterion of #277 about `packages/adapter-bun/src/handler.js`

**`packages/packs/bundled`**
- From: format-checked
- To: exempt from the format check, approved by the owner, because the text is vendored and part of the shipped pack's content hash

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `repo-scaffold`: `Single quality command` names the Rust production rules; `Lint and format` is replaced by `Lint and format checks`, which covers component format, states the type-aware limit and names the exemptions; `No unwrap or expect in Rust production code` and `No lint attributes in Rust production code` are added.
- `adapter-bun-fork`: `Vendored adapter package` is replaced by `Vendored adapter package exempt from lint and format`; `Documented divergence from upstream` no longer mentions lint and format configuration in the package.
- `ci-pipeline`: `Grouped task names` says that `task lint:rust` also runs the check for lint attributes.
- `observability`: a new requirement, `pi-acp telemetry needs a working scrubber`.

## Impact

- **Configuration:** `bunfig.toml` and `clippy.toml` (new), `.oxlintrc.json`, `Taskfile.yml`; removed: `.oxfmtrc.json`, `packages/adapter-bun/.oxfmtrc.json`, `packages/adapter-bun/.oxlintrc.json`.
- **Code:** `crates/pi-acp/src/{scrub,telemetry,main}.rs`, `scripts/lint/`, repository tests in `tests/repo/`, plus the one-time formatting.
- **Docs:** `AGENTS.md`, `packages/adapter-bun/README.md`.
- **Dependencies:** none added.
- **Open branches** that edit components may conflict with the formatting commit.
