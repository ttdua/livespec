## MODIFIED Requirements

### Requirement: Journey runner configuration
`e2e.config.ts` SHALL declare one target named `web` with a Chrome headless shell engine (Chrome for Testing, started from `CHROME_HEADLESS_SHELL_PATH`), an `app.url` of `http://127.0.0.1:0` so that each run serves the app on a free loopback port, and an `app.identity` of `http://127.0.0.1:4410/` with `app.environment` `test` so that cache keys do not depend on the assigned port. Its `app.command` SHALL run the existing dev server on `{port}` with `--strictPort`, passing the app's variables by name in `inheritEnv`, and MUST NOT set `reuseExisting`, so a run never attaches to a server it did not start. The cache SHALL be `read-write` outside CI and `read-only` with `strict` under `CI`. `.e2e/cache/` MUST be committed and the other `.e2e/*` paths MUST be gitignored. Dependencies `e2e`, `@e2e-dev/web`, `ai` (major 7) and `@ai-sdk/openai-compatible` SHALL be pinned exactly, and `playwright` MUST NOT be added.

#### Scenario: Cache committed, output ignored
- **WHEN** the repository tests run
- **THEN** `.e2e/cache/x` is not ignored and `.e2e/report.json` is ignored

#### Scenario: Pinned dependencies
- **WHEN** the repository tests run
- **THEN** the four dependencies are present in `package.json` with exact versions and no `playwright` dependency exists

#### Scenario: Identity keeps the recorded cache key
- **WHEN** the repository tests read the `web` target's app declaration
- **THEN** its `app.url` uses port `0`, its `app.command` passes `{port}` and `--strictPort` without `reuseExisting`, and its `app.identity` with its `app.environment` `test` digests to the `appIdentity` recorded in every `.e2e/cache/*.json` entry

#### Scenario: Two worktrees replay at the same time
- **WHEN** `bun run test:journeys:replay` runs in two worktrees at the same time
- **THEN** each run starts its own dev server on a different free port and both pass replayed from the committed cache
