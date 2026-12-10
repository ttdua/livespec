## ADDED Requirements

### Requirement: Remote file conventions are tested
A repository test run by `bun run check` SHALL list every `*.remote.ts` under `apps/web/src` and fail unless each file (1) is under `src/lib/features/<feature>/remote/` or `src/routes/`, (2) exports only remote functions (`query`, `query.batch`, `query.live`, `form`, `command`, `prerender`), and (3) is reachable through static imports from a `+*` file under `src/routes/`, `src/hooks.server.ts` or `src/hooks.client.ts` (a missing hook file is ignored). The test SHALL resolve relative paths, `#lib`, `$lib`, the `#dev-adapters` and `#dev-extensions` aliases, barrel files and `.svelte` imports; a dynamic `import()` does not count. `export type` and `export interface` are not exports for rule (2); a re-export is. The failure message MUST name the file and the rule it breaks.

#### Scenario: Remote file in the wrong folder fails
- **WHEN** a `*.remote.ts` file lies outside `src/lib/features/<feature>/remote/` and `src/routes/`
- **THEN** the test fails and names the file and the location rule

#### Scenario: Remote file with a non-remote export fails
- **WHEN** a remote file exports a constant, a type value or a plain function
- **THEN** the test fails and names the file and the export

#### Scenario: Unimported remote file fails
- **WHEN** no page, layout or hook imports a remote file, directly or transitively
- **THEN** the test fails and names the file

#### Scenario: Remote file reached only through an alias or barrel passes
- **WHEN** a remote file is imported only by a `.svelte` file through `#lib` or by a dev adapter module that `hooks.server.ts` imports through `#dev-adapters`
- **THEN** the test counts it as imported

#### Scenario: Dynamic import does not count
- **WHEN** a remote file is reached only through a dynamic `import()`
- **THEN** the test fails and names the file

#### Scenario: Conforming remote files pass
- **WHEN** every remote file is in an allowed folder, exports only remote functions and is imported
- **THEN** the test passes
