## Why

Type checking and linting are the slowest parts of the pre-commit hook, and the repository maintains three separate oxc packages plus a build workaround for a Bun 1.4 bug. Bun 1.5.0 fixes that bug and ships a type checker on TypeScript 7.1, a linter, a formatter and an ahead-of-time compiler. Upgrading now makes the local gate faster with fewer dependencies, returns `adapter-bun` closer to its new upstream release, and shrinks the `livespec` binary to 108 MB: 24 % smaller than on Bun 1.4.5 (142 MB) and 44 % smaller than a JIT build on 1.5.0 (192 MB). Sources: #270 and #271.

## What Changes

**Bun version**
- From: `bun@1.4.5`, minimum 1.4
- To: `bun@1.5.0`, minimum 1.5
- Impact: contributors must upgrade their local Bun

**Web application type check**
- From: `svelte-check` on TypeScript 6
- To: `svelte-check` on TypeScript 7.1, installed beside TypeScript 6
- Impact: non-breaking; adds `@typescript/native` and `@sveltejs/ts-content-mapper`

**Lint and format**
- From: oxlint, oxlint-tsgolint and oxfmt
- To: `bun lint` and `bun fmt`, reading the same config files
- Impact: three dependencies removed; editors lose inline lint findings until Bun ships a language server

**`adapter-bun` fork**
- From: upstream 1.0.3, bundling the executable in a child process (#225)
- To: upstream 1.0.4 with SvelteKit 3.6.0, bundling in the build process
- Impact: `compile.js` is removed

**`livespec` binary**
- From: JIT with bytecode
- To: compiled ahead of time
- Impact: smaller, faster start, less memory. **Behaviour change:** the binary no longer loads a `.env` or `bunfig.toml` file from the directory it is started in

**Test determinism**
- From: a test that runs `task test:unit` can rebuild the web app while other tests read it
- To: such a test fails fast when the build is stale, and a guard refuses new ones

**Lint on a clean clone**
- From: `task lint:ts` fails until something has generated SvelteKit's types
- To: the types are generated once, before lint and the web type check

**Specification wording**
- *Web application served through the fork* names port 4317 as the default, as `app-daemon` and the code already do. The old scenario text said a free port; its name stays because a delta cannot rename a scenario.
- *Strict TypeScript* states what is really type-checked (#271).
- *Fast type check* states that type checks are never incremental, as they are today.
- *Lint and format* states that `.svelte` script blocks are linted. They already are today, although the spec says otherwise.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `repo-scaffold`: *Bun workspace layout* (minimum version), *Pinned core versions* (exact npm aliases), *Strict TypeScript* (scope), *Lint and format* (tools, `.svelte` wording)
- `ci-pipeline`: *Fast type check* (TypeScript 7.1 for the web app, full checks only), *Local git hooks* (tool-neutral wording)
- `adapter-bun-fork`: *Vendored adapter package*, *Application-owned entry* and *Documented divergence from upstream* (baseline 1.0.4), *Single executable with embedded assets* (fresh handoff file), *Web application served through the fork* (ahead-of-time compilation, no `.env`, default port wording)
- `test-determinism`: *Test determinism guards* (a nested task that rebuilds the web app)

## Impact

- **Dependencies:** removes `oxlint`, `oxlint-tsgolint`, `oxfmt`; adds `@typescript/native` (npm alias of `typescript@7.1.2`) and `@sveltejs/ts-content-mapper`; updates `@types/bun`, `bun-types`, `svelte-check`, `@sveltejs/kit`, `@sveltejs/adapter-server`.
- **Code:** `Taskfile.yml`, `package.json`, `bun.lock`, `apps/web` config, `packages/adapter-bun`, `scripts/measure-binary.ts`, repository tests, `AGENTS.md`. `playwright.config.ts` joins the type-checked files.
- **CI:** `e2e.yml` picks up the new Bun through `setup-bun`; no workflow file changes.
- **Not affected:** `task` names, git hooks, database, public APIs, `pi-acp`.
