# Verification Report

**Change**: `user-journeys`
**Verified at**: `2026-12-11 09:28`
**Iteration**: `1`
**Verifier**: parent session (fresh runs) with `superspec.verifier` for independent evidence

---

## 1. Structural Validation (`openspec validate user-journeys`)

- [x] The command passes for this change

```text
Change 'user-journeys' is valid (exit 0). 3 warnings: requirement text over 500 characters
("Journeys cover user scenarios", "Initial journeys", "Journey runner configuration").
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 17 of 17.

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | none | no |

---

## 3. Requirement Evidence

- [x] ADDED: implementation evidence (file / line)
- [x] REMOVED: not applicable (none)
- [x] RENAMED: not applicable (none)

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Journeys cover user scenarios | ADDED | Pass | `tests/journeys/*.journey.ts` (13 tests); checker `tests/repo/journeys-check.ts`, `tests/repo/journeys.test.ts:46`; `tests/e2e` unchanged |
| Initial journeys | ADDED | Pass | 4 journey files match the plan matrix (13 scenarios) |
| Seeding outside the agent | ADDED | Pass | `tests/journeys/support/seed.ts`; `beforeEach` in `dialogs.journey.ts:5`; guard `journeys.test.ts:69` |
| Journey runner configuration | ADDED | Pass | `e2e.config.ts` (target `web`, `chromeHeadless()`, `127.0.0.1:4410`, `--strictPort`, `inheritEnv`, cache modes); `package.json:23,24,46,47`; `.gitignore:14-15`; `gitignore.test.ts:30`, `journeys.test.ts:13,20` |
| Model only locally | ADDED | Pass | `e2e/model.ts` (process.env only, `CI_MODEL_CALL_FORBIDDEN` under `CI`) |
| CI replay gate | ADDED | Pass | `.github/workflows/ci.yml:21-39`; `.github/actions/chrome-headless-shell/action.yml` (sha256 check); `tests/repo/ci.test.ts:28-86` |
| Rule for later changes | ADDED | Pass | `AGENTS.md:16,17,43`; `docs/design/workbench/03-change-breakdown.md:29,137`; `30-platform.md:24`; `agents-md.test.ts:41` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test (11 of 11; two marked below)
- [x] The project test command was run fresh in this step

**Test command**: `bun run test` (cwd worktree). **Result**: exit 0, 3580 pass, 0 fail, 409 files.
Also fresh: `bun run build` exit 0; `bun run test:e2e` 46 passed (verifier); `env -u E2E_MODEL_* bun run test:journeys:replay` exit 0, 13 passed, 12 replayed, no model tokens.

| Scenario | Test |
|---|---|
| Journey names a living scenario | `tests/repo/journeys.test.ts` (checker plus bad fixtures) |
| Actions through the agent, results through expect | same checker (bans agent.assert/waitFor/extract) plus review |
| All initial journeys recorded | `test:journeys` record run done at apply (13/13); replay now 13/13. **Not verified in this run**: no record run (needs a model) |
| Seed does not operate the UI | `journeys.test.ts:69` |
| Cache committed, output ignored | `gitignore.test.ts:30` |
| Pinned dependencies | `journeys.test.ts:13,20` |
| Missing cache entry in replay | verifier run: one entry removed -> exit 3, `CI_MODEL_CALL_FORBIDDEN`, restored |
| Replay without a model | replay run: 13 passed, 12 replayed |
| CI job shape | `tests/repo/ci.test.ts` |
| CI job passes without a secret | **Not verified**: needs a GitHub Actions run on the PR |
| Convention documented | `agents-md.test.ts:41` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations in apply.md, match the code

Matched: both scripts (plus `rm -rf .e2e/data`, recorded in apply.md), `isCI`/`createModel`, seed helper signatures, journey title form, config keys (target `web`, `4410`, `LIVESPEC_DATA_DIR` by name), CI job `journeys`, browser decision.

**Drift warnings** (non-blocking):

- plan.md Contracts still show the scripts without `rm -rf .e2e/data` (deviation recorded in apply.md).
- Lower dialogs are inert is proven indirectly (owner-approved, design.md and apply.md).
- Linux CI install path (apt, download, `ldd`) not exercised: not verified.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --short` empty before this receipt)

**Commit range**: `afe3b8c..0d8dde6`

---

## Overall Decision

- [x] PASS_WITH_WARNINGS: proceed, noting: the CI job and the Linux browser install were not run on a real GitHub runner; no model-backed record run in this verify; three requirement texts over 500 characters (openspec warning); the inert scenario is proven indirectly by owner decision.

**Next step**:

Run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`.
