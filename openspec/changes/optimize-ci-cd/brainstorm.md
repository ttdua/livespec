## Design Summary

Realign the livespec CI/CD with the updated CI skills (`ci-pipeline-design`, `task-runner-standards`, `release-pipeline`):

- **One command surface.** A root `Taskfile.yml` (go-task) is the only home of the repository commands, for local work and CI. Commands are grouped with `:` so each name says what it covers, and each umbrella task runs its group:

  ```
  fmt     fmt:ts · fmt:rust · fmt:go
  lint    lint:types · lint:ts · lint:format · lint:rust · lint:go
  test    test:unit · test:rust · test:go
  test:os → test:macos (no macOS-specific tests yet)
  e2e     e2e:playwright · e2e:journeys:replay
          e2e:journeys:record · test:smoke (manual only)
  build   build:web · build:pi-acp
  dev     dev:web
  check   lint → test → build, in order, stopping at the first failure
  setup   install the git hooks
  ```

  The root `package.json` loses its `scripts`; `apps/web` keeps its package-local `dev`, `build` and `typecheck` scripts, which the Taskfile and the Playwright and journey configs call. Living specs, `AGENTS.md`, READMEs and repository tests that name `bun run <script>` switch to the matching `task` name; the behaviour behind each name does not change.
- **Local gate through git hooks.** A committed `lefthook.yml` runs `task fmt` + `task lint` on pre-commit and `task test` + `task test:os` on pre-push. `task setup` installs the hooks. Lefthook and Task are installed on the machine (Homebrew or binary) and documented, not added as dependencies.
- **Supported OS: macOS.** macOS is the only OS that gets OS-specific tests. No test needs macOS today, so `test:macos` exists as an empty task ("no OS-specific tests yet") and no `test-macos` CI job is created yet.
- **No pull request workflow.** fmt, lint, OS-neutral tests and build move out of CI into the hooks. With no OS-specific tests, `ci.yml` is removed; pull requests have no CI check until the first macOS-specific test adds the `test-macos` job and `ci-ok`.
- **E2E after merge stays mandatory.** `e2e.yml` keeps running on push to `main` (plus manual dispatch), with Playwright and journeys replay as parallel jobs reporting `e2e-ok`. Its jobs call `task` instead of `bun run`.
- **Release hardening (`pi-acp-release.yml`).** Release still starts only from a `pi-acp-v*` tag push and never re-runs the gates. Preflight gains the checks the skill requires (tag format, tagged commit is on `origin/main`, tag matches the crate version, `e2e-ok` is green), `concurrency` is added, and publishing becomes "create draft, then publish in the same job" with `gh`, failing if the release already exists. Cosign signing is out of scope.

**Specified requirements this change alters**

- `repo-scaffold` / *Continuous integration*: today a workflow SHALL run `bun run check` on every pull request and every push to `main`. This change replaces that with: the local hooks run the quality gate, CI runs only OS-specific tests on pull requests (none yet) and e2e after merge.
- `repo-scaffold` / *Contributor conventions*: `AGENTS.md` gains `task setup` and the `task` commands.
- `user-journeys` / *CI replay gate*: the spec places the replay job in `ci.yml`, but the code has already moved it to `e2e.yml`. This change fixes the spec to match.
- `repo-scaffold` / *Single quality command*: the quality command becomes `task check` (typecheck, lint, format check, tests, build, stop at first failure); `bun run check` is removed.
- Every living spec that names a root `bun run <script>` (about 60 mentions across 12 capabilities, e.g. `test-determinism`, `domain-contracts`, `user-journeys`, `adapter-bun-fork`) is renamed to the matching `task` name. Wording only, no behaviour change.

## Alternatives Considered

### Alternative A: Keep a minimal PR check (`ci-ok` running `task build`)
- **Approach**: keep a small `ci.yml` so pull requests still get a signal.
- **Pros**: outside contributors who skip the hooks still get a red check on a broken build.
- **Cons**: contradicts the skill (CI never runs OS-neutral work); a build-only check gives weak protection anyway.
- **Why not chosen**: the user picked the skill-conformant path; the gap is accepted, documented in the PR template and `AGENTS.md`, and `e2e-ok` still catches a broken `main` before any release.

### Alternative B: Hooks only, no Taskfile
- **Approach**: lefthook calls `bun run …`, `cargo …`, `go …` directly.
- **Pros**: no new tool.
- **Cons**: commands live in three places (hooks, workflows, `package.json`) and drift; the skill mandates go-task.
- **Why not chosen**: breaks the "CI and local call the same `task <name>`" rule.

### Alternative C: Lefthook as a pinned devDependency
- **Approach**: `bun add -E lefthook` so `bun install` brings the hook manager.
- **Pros**: hooks install themselves on a fresh clone.
- **Cons**: adds a dependency and a postinstall side effect.
- **Why not chosen**: the user chose the machine install, documented through `task setup`.

### Alternative D: Keep root `package.json` scripts as thin aliases
- **Approach**: Taskfile owns the commands; `"test": "task test:unit"` and similar aliases stay.
- **Pros**: no spec or doc rename.
- **Cons**: two name layers to keep in sync, plus a repository test to prove the aliases point right.
- **Why not chosen**: the user chose a single source of commands.

## Agreed Approach

Skill-conformant layout: Taskfile + lefthook for the local gate, no pull-request workflow until a macOS-specific test exists, `e2e.yml` on `main` as the mandatory gate, and a hardened tag-triggered release, all in one change.

## Key Decisions

- Supported OS for OS-specific tests: macOS only (user decision); Linux stays the runner OS for e2e and the Linux release targets.
- Pull requests: no CI workflow while no OS-specific test exists (user accepted recommendation 2a).
- Commands: Taskfile is the single source, grouped with `:`; root `package.json` scripts removed, `apps/web` package scripts kept (user decision).
- Lefthook and Task: machine install, no new dependency (user accepted 3a).
- Release: preflight (tag format, ancestor of `origin/main`, crate version, `e2e-ok`), `concurrency`, draft-then-publish with `gh`; no cosign yet (user accepted 4a). Tag prefix `pi-acp-v*` stays for the monorepo.
- `main` has no branch protection today; with no PR workflow there is no required check to set. When `ci-ok` comes back with `test-macos`, it becomes the only required check.

## Open Questions

None for the user. Command layout and task names are left to `design.md`.
