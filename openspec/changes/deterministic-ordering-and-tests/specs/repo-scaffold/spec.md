## MODIFIED Requirements

### Requirement: Contributor conventions
The repository root SHALL contain an `AGENTS.md` that states the install and quality commands, the workspace layout, how to add a package, and the conventions (Bun only, English for code, docs and commits, the coding-standards skills, TDD, and the flaky test rule), and a `.gitignore` that excludes dependencies, build output, generated SvelteKit files and local environment files except an example file. The flaky test rule SHALL say that a flaky test issue names its class (time, readiness or shared resource) and that its fix names the guard in `tests/repo/test-determinism.test.ts` that stops the class, or adds one. The repository SHALL contain `.github/ISSUE_TEMPLATE/flaky-test.md`, which asks for the symptom, the failing run, the class, the root cause evidence and the guard.

#### Scenario: Generated and local files stay untracked
- **WHEN** a contributor runs `bun install && bun run check`, creates a `.env` file, and then runs `git status`
- **THEN** no file under `node_modules/`, `.svelte-kit/`, `build/` or `dist/` and no `.env` file appears as untracked

#### Scenario: Example env file is not ignored
- **WHEN** a contributor creates `.env.example` and runs `git status`
- **THEN** `.env.example` is listed as untracked

#### Scenario: AGENTS.md names the commands
- **WHEN** `AGENTS.md` is read
- **THEN** it names `bun install`, `bun run check` and each step `bun run check` runs

#### Scenario: AGENTS.md names layout and conventions
- **WHEN** `AGENTS.md` is read
- **THEN** it describes `apps/web` and `packages/*`, the steps to add a package, and the conventions Bun only, English for code, docs and commits, the coding-standards skills and TDD

#### Scenario: Flaky test rule and template
- **WHEN** `AGENTS.md` and `.github/ISSUE_TEMPLATE/flaky-test.md` are read
- **THEN** `AGENTS.md` names the three flaky classes and `tests/repo/test-determinism.test.ts`, and the template asks for the symptom, the failing run, the class, the root cause evidence and the guard
