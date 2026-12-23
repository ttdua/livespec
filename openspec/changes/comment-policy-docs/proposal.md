## Why

The owner allows no comments in production code except JSDoc (#275), because comments there mostly rationalise or hide a problem. The rules agents read say the opposite: the global agent rules require `shortcut:` comments, and the coding-standards skills require a comment that justifies each exception. Agents get two conflicting instructions and keep adding the comments that #285 will refuse and #286 must remove. Aligning the rules now stops new ones at the source.

## What Changes

**Comment policy in `AGENTS.md`**
- From: no rule about comments, only about suppressions.
- To: production code holds no comments except JSDoc on a declaration, which describes the contract with the caller. Unclear code is renamed or split, debt goes to an issue, and any other comment needs an entry in the owner-approved list.
- Reason: owner decision in #275.
- Impact: non-breaking; contributors and agents. No tool enforces it until #285.

**Repository test**
- `tests/repo/agents-md.test.ts` checks that `AGENTS.md` states the policy.

**Owner's rules outside the repository** (not part of the PR; summarised in `owner-rules.md` of this change)
- The global agent rules, four owner-maintained skills (`coding-standards`, `svelte-coding-standards`, `tauri-rust-standards`, `ddd-standards`), the `codebase-audit` skill and the `code-reviewer` agent stop asking for or accepting explanatory comments.
- `coding-standards` holds the full policy and wins over every other skill on this subject.
- The owner approves the exact diff before anything is saved.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `repo-scaffold`: requirement "Contributor conventions" adds the comment policy to the conventions `AGENTS.md` states, with one new scenario.

## Impact

- Repository: `AGENTS.md`, `tests/repo/agents-md.test.ts`, `openspec/specs/repo-scaffold/spec.md`. No production code, dependency, API or schema changes.
- Owner's machine: rules for all of the owner's projects. Existing comments in other projects become violations when that code is reviewed.
- Out of scope: lint enforcement (#285), removing existing comments (#286), the exception registry format (#280), third-party skills, the `// timeout:` reason in tests.
