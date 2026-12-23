## Design Summary

Source: issue #277, part of #275. Scanned again at commit `749c2612`.

**Goal.** No production file escapes lint or format, except what the owner has approved by name.

**What changes for a contributor**

| Area | Today | After |
| --- | --- | --- |
| `.svelte` format | Not checked | `task lint:format` fails on an unformatted component; `task fmt` writes it |
| `.svelte` script lint | Runs, but without the type-aware rules | Unchanged; the spec states what runs and what does not |
| Rust `unwrap` / `expect` | Allowed anywhere | Refused in production code; free in test code |
| Rust `allow` / `expect` attributes | Allowed anywhere | Refused in production code, with no exception today; free in test code |
| Format settings | `bun fmt` reads a file in oxfmt's format | `bun fmt` reads the `[fmt]` section of `bunfig.toml`; no oxfmt file is left |
| `packages/packs/bundled` format | Checked | Exempt: vendored skills |
| `packages/adapter-bun` lint and format | Six files skipped by a config inside the package, the rest checked | The whole package is exempt, declared in the repository's own lint and format configuration |

**Specified requirements this change alters**

- `adapter-bun-fork` › Vendored adapter package: "the package files MUST pass the repository lint and format checks" is replaced by the exemption. The scenario "Vendored files pass the gate" becomes "Vendored files are exempt".
- `adapter-bun-fork` › Documented divergence from upstream: the README stops naming the package's own lint and format configuration, which is removed.
- `repo-scaffold` › Lint and format: `.svelte` files become format-checked, so the scenario "Unformatted component is not reported" is reversed. The repository also stops holding an oxfmt configuration file. The rule that every file under `packages/*/src` gets the production rules, including `livespec/no-test-code-in-src`, no longer covers `packages/adapter-bun`.
- `repo-scaffold` gains requirements for the Rust rules above.
- `ci-pipeline` › Grouped task names: `task lint:rust` also runs the check for lint attributes.
- `observability` gains a requirement: pi-acp telemetry does not start without a working scrubber.

**Change to the issue's acceptance criteria (owner decision)**

- "A lint error in `packages/adapter-bun/src/handler.js` fails `task lint:ts`" no longer applies. The opposite holds: no file of the package is reported.
- The scope item "Lint the six `adapter-bun` files, or present each remaining exclusion to the owner" is settled by its second half: the owner approved excluding the package.
- The other three criteria are unchanged.

**What still protects `adapter-bun`.** The exemption covers lint and format only. The package's tests, the hashes of its unchanged upstream files, and the existing type checks keep running.

## Alternatives Considered

### `packages/adapter-bun`

Linting the six skipped files reports 88 errors, 47 once the build-time module has types.

#### Alternative A: Fix the files the fork already changed, keep the pristine files with named rules off

- **Pros**: the code this repository wrote meets the production rules; unchanged upstream files can still be copied over in a rebase.
- **Cons**: widens the diff to upstream in three files; needs a list of rules switched off per file.
- **Why not chosen**: the owner does not want the fork touched.

#### Alternative B: Fix every file

- **Pros**: fewest exceptions.
- **Cons**: five files diverge from upstream and need a manual merge at every rebase; replacing `||` with `??` can change how an empty header is handled.
- **Why not chosen**: same reason, at a higher cost.

#### Alternative C: Exempt the whole package (chosen)

- **Pros**: no change to vendored code; one visible exemption instead of six hidden ones.
- **Cons**: errors in the fork's own changes (`src/entry.js`, `set_origin` in `src/handler.js`) are found only by tests and type checks.

### Format configuration

`bun fmt` skips `.svelte` files today because it finds `.oxfmtrc.json` and then follows oxfmt's defaults, where Svelte is opt-in. With its own configuration Svelte is on by default.

- **Keep `.oxfmtrc.json` and switch Svelte on there**: only the 77 components change. Not chosen: the owner wants nothing of oxfmt left.
- **Move the settings to `bunfig.toml` (chosen by the owner)**: one tool, one configuration. Bun's own style breaks some union types differently, so 40 `.ts` files change once as well.

### Lint configuration

- **Move it to `bunfig.toml` too**: tried and rejected. `bun lint` then ignores every `.svelte` file, against the goal of this change, and Bun's default rules add 1,152 findings.
- **Keep `.oxlintrc.json` (chosen by the owner)**: component scripts stay linted. The file name is oxlint's, but `bun lint` is the only tool that reads it.

### `.svelte` formatter

- **Formatter built into Bun 1.5 (chosen)**: no new dependency, same command and settings as every other file.
- **Prettier with its Svelte plugin**: two new dependencies and a second formatter to keep in agreement with the first. Not chosen because the built-in one covers the need.

### The two `expect` calls in `crates/pi-acp/src/scrub.rs`

They compile constant patterns the first time something is scrubbed.

- **Approve them as exceptions**: rejected by the owner, the reason was not strong enough.
- **Skip a pattern that does not compile**: rejected. Secrets could leave the process unfiltered.
- **Compile the patterns when telemetry starts (chosen)**: telemetry cannot start without a working scrubber. A broken pattern turns telemetry off with one line on stderr, as an invalid telemetry setting does today, and the adapter keeps serving. Tried on the real code: every Rust test passes, and no `expect` is left in production code.

### Unapproved Rust `allow`

- **Compiler lints only**: they miss `#![allow(...)]` at the top of a file and accept every `#[expect(...)]`. Not enough on its own.
- **Compiler lints plus a small check of the attributes (chosen)**: closes both gaps. #280 later replaces the small check with its registry.

## Agreed Approach

1. Exempt `packages/adapter-bun` completely from lint and format, in the repository's root configuration. Its code is not edited; its two own configuration files are removed, because they override the root exemption, and its README stops mentioning them.
2. Move the format settings to `bunfig.toml`, remove every oxfmt configuration file, and format the repository once, in a commit of its own: 117 files change (77 `.svelte`, 40 `.ts`). Type checks and lint pass on the result.
3. Make the pi-acp scrubber compile its patterns when telemetry starts, then refuse `unwrap`, `expect` and every `allow`/`expect` attribute in production Rust. Test code (`#[cfg(test)]` modules and `crates/*/tests/`) stays free.
4. Correct the spec on component scripts, with a test for the limit it states.

## Key Decisions

- **The owner exempts `packages/adapter-bun` from lint and format completely** (this session): it is a fork of a SvelteKit project and is not to be modified for these rules.
- **Format moves to `bunfig.toml`, lint stays in `.oxlintrc.json`** (owner, this session).
- **`fake-pi` follows the production Rust rules**, although only tests use it: it lives in `src/`, and it passes today.
- **The type-aware gap in component scripts is recorded, not closed.** The same faulty script gives four errors in a `.ts` file and one in a `.svelte` file, because the linter runs no type-aware rule there. The follow-up is #302.
- **The Rust rules start with no exception list.** Production code has none to record; #280 adds the way to approve one.
- **The Rust check stays small.** The registry and its checker belong to #280, comments to #285.

### Exceptions approved by the owner

| Exception | Reason | Status |
| --- | --- | --- |
| `packages/adapter-bun/**`: lint and format | Fork of an outside project, not to be modified | Approved by the owner in this session |
| `packages/packs/bundled/**`: format | Skills vendored from an outside project. Bun's style would rewrite one of them, `api-and-interface-design/SKILL.md`, into a less readable example. The text is embedded in the application and part of the pack's content hash, so formatting would change the shipped pack | Approved by the owner in this session |

No Rust exception is needed.

## Open Questions

- **Conflicts**: the formatting commit touches files that open branches, such as `ui-timelines`, may also edit. Whichever lands later rebases and runs `task fmt`.
