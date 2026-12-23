## MODIFIED Requirements

### Requirement: Contributor conventions
The repository root SHALL contain an `AGENTS.md` that states the install, setup and quality commands (`task setup` after clone, `task check`, and the `task` names of each step), the workspace layout, how to add a package, and the conventions (Bun only, English for code, docs and commits, the coding-standards skills, TDD, where package tests live and that `src/` holds no test code, the flaky test rule, and the comment policy), and a `.gitignore` that excludes dependencies, build output, generated SvelteKit files and local environment files except an example file. The flaky test rule SHALL say that a flaky test issue names its class (time, readiness or shared resource) and that its fix names the guard in `tests/repo/test-determinism.test.ts` that stops the class, or adds one. The comment policy SHALL say that:

- production code holds no comments except JSDoc (in Rust and Go, doc comments) on a declaration or member;
- JSDoc says what the declaration does for its caller (behaviour, parameters with units and preconditions, result, errors and visible side effects), and never why the code is written this way, a trade-off or debt;
- code that needs an explanation is renamed or split, or its constraint is held by a type or a test, and debt goes to an issue;
- any other comment, tool directives included, needs an entry in the exception list approved by the owner, a reason written next to the code approves nothing, and an agent never approves its own entry;
- test code is free, and configuration files are not covered.

#### Scenario: Generated and local files stay untracked
- **WHEN** a contributor runs `bun install && task check`, creates a `.env` file, and then runs `git status`
- **THEN** no file under `node_modules/`, `.svelte-kit/`, `build/` or `dist/` and no `.env` file appears as untracked

#### Scenario: Example env file is not ignored
- **WHEN** a contributor creates `.env.example` and runs `git status`
- **THEN** `.env.example` is listed as untracked

#### Scenario: AGENTS.md names the commands
- **WHEN** `AGENTS.md` is read
- **THEN** it names `bun install`, `task setup`, `task check` and each `task` that `task check` runs

#### Scenario: AGENTS.md names layout and conventions
- **WHEN** `AGENTS.md` is read
- **THEN** it describes `apps/web` and `packages/*`, the steps to add a package, and the conventions Bun only, English for code, docs and commits, the coding-standards skills and TDD

#### Scenario: Flaky test rule
- **WHEN** `AGENTS.md` is read
- **THEN** `AGENTS.md` names the three flaky classes and `tests/repo/test-determinism.test.ts`

#### Scenario: Test location rule
- **WHEN** `AGENTS.md` is read
- **THEN** it says package tests live in `packages/<name>/tests/`, that `src/` is production only, and names the lint rule `livespec/no-test-code-in-src`

#### Scenario: Comment policy
- **WHEN** `AGENTS.md` is read
- **THEN** one convention states each point of the comment policy and names `lint/exceptions.json` as the exception list
