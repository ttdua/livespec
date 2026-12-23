## 1. Scrubber compiled at telemetry start

Blocked by: none

- [ ] 1.1 Write failing tests in `crates/pi-acp/src/scrub.rs`: a broken key pattern and a broken string pattern each make the constructor return an error with a one-line message; move the existing vector and idempotence tests to a `Scrubber` value
- [ ] 1.2 Replace the two lazy statics with `Scrubber` and pass it through `crates/pi-acp/src/telemetry.rs`, so that a client cannot be built without one
- [ ] 1.3 Test and implement one start function in `crates/pi-acp/src/telemetry.rs` that returns settings and scrubber or the error; `crates/pi-acp/src/main.rs` prints it in one line and keeps serving
- [ ] 1.4 Run the Rust tests, including the shared vectors and `crates/pi-acp/tests/telemetry.rs`

## 2. Rust production rules

Blocked by: 1

- [ ] 2.1 Write failing tests for the attribute check: refused forms, test code, `#[cfg(test)] mod name;` files, comments and strings
- [ ] 2.2 Add the attribute check under `scripts/lint/`
- [ ] 2.3 Write failing tests that run the Clippy command of `lint:rust` on a temporary crate: `unwrap`, `expect`, suppressed `unwrap`, and test code
- [ ] 2.4 Add the production Clippy run and the attribute check to `lint:rust` in `Taskfile.yml`
- [ ] 2.5 Describe the rules in `AGENTS.md`, with its repository test

## 3. Exemptions, format configuration and one-time formatting

Blocked by: 2

- [ ] 3.1 Write failing tests: files under `packages/adapter-bun` are not reported by lint or format, files under `packages/packs/bundled` are not reported by format, a `.svelte` file is, `bun fmt` leaves excluded files alone, both ignore lists equal the spec, and stray configuration files and a `[lint]` section are refused
- [ ] 3.2 Exempt `packages/adapter-bun` in `.oxlintrc.json`, delete its two configuration files, and remove its entry from the plugin's test folder overrides
- [ ] 3.3 Move the format settings to `[fmt]` in `bunfig.toml` with both exemptions, delete `.oxfmtrc.json`, and add `bunfig.toml` to what the tests read
- [ ] 3.4 Update `packages/adapter-bun/README.md` and `AGENTS.md`
- [ ] 3.5 Add the test that pins the type-aware limit in component scripts
- [ ] 3.6 Commit the one-time formatting alone; check that only formatting changed and that `packages/adapter-bun` and `packages/packs/bundled` did not
- [ ] 3.7 Run `task check` and show each acceptance criterion on a deliberate violation
