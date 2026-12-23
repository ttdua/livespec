## Design Summary

**Intent.** Comments in production code mostly rationalise or hide a problem. The rules that agents and contributors read must therefore forbid them, instead of asking for them. Today the owner's decision (#275) and the written rules contradict each other.

**The policy**, stated the same way everywhere:

1. Production code holds no comments. The only documentation allowed in it is JSDoc (or the language's doc comment, such as Rust `///`) attached to a declaration or member.
2. JSDoc says what a declaration does for its caller: behaviour, parameters (with units and preconditions), result, errors and visible side effects. It never says why the code is written this way, defends a trade-off or records debt.
3. Code that needs an explanation is renamed, split, or given a type or test that holds the constraint.
4. Debt goes to an issue, never into the code.
5. Any other comment, tool directives included, is an exception. It is valid only when it is in the project's list of exceptions approved by the owner. A reason written next to the code approves nothing. An agent proposes an entry and waits; it never approves its own.
6. A project without such a list has no exceptions. The agent proposes the list together with its first entry.
7. Test code is free.

**What changes**

| Place | Change | In the PR |
|---|---|---|
| `AGENTS.md` of this repository | States the policy | yes |
| Repository test of `AGENTS.md` | Checks that the policy is stated | yes |
| `~/.pi/agent/AGENTS.md` | The `shortcut:` comment rule becomes "debt goes to an issue" | no |
| `coding-standards` skill | Holds the full policy and overrides stack skills; "exceptions need a comment", "explain why" and the example with a justifying comment are removed | no |
| `svelte-coding-standards` skill | The exception kinds it already lists need no comment; any other needs the approved list | no |
| `tauri-rust-standards` skill | `unsafe` needs the owner's approval; its invariant goes in a `# Safety` doc section instead of a `// SAFETY:` comment | no |
| `ddd-standards` skill | An inline allow marker is valid only with an entry in the approved list | no |
| `codebase-audit` skill, `code-reviewer` agent | A `shortcut:` or TODO comment in production code is itself a finding, with or without an issue | no |

**Specified requirement altered.** `repo-scaffold`, requirement "Contributor conventions": the conventions that `AGENTS.md` states gain the comment policy, with a new scenario. No other requirement changes.

**Limits**

- Enforcement by lint is #285; removing existing comments is #286. Until then existing code breaks the stated policy, and that is not an approval.
- `lint/exceptions.json` accepts only suppressions today: an entry for a plain comment would fail `task lint` as stale. Until #285 adds that kind, no plain comment can be approved in this repository.
- The policy covers production code, not configuration files (YAML, TOML, shell), as in #285.
- The `// timeout:` reason in tests stays (`test-determinism`).
- Third-party skills, including the Rust and Go language skills, are not edited. Some still ask for "why" comments; `coding-standards` states that it wins.
- The edits outside the repository apply to all of the owner's projects, so existing comments elsewhere become violations when that code is reviewed.

## Alternatives Considered

### Alternative A: Comments forbidden by default, one owner-approved list
- **Approach**: The seven rules above. The full policy lives in `coding-standards`; other rules follow it.
- **Pros**: One rule with no judgement about which comment is good enough; matches the lint planned in #285; approval is visible in one place.
- **Cons**: A real constraint costs more work, because it needs a name, type or test.
- **Why chosen**: See Agreed Approach.

### Alternative B: Keep "why" comments, forbid the rest
- **Approach**: Allow comments that explain a trade-off or workaround, and refuse those that restate the code.
- **Pros**: Smallest edit to the skills.
- **Cons**: An excuse looks the same as a reason, so the author of the problem decides what passes.
- **Why not chosen**: It keeps the behaviour the owner wants to stop.

### Alternative C: Allow a comment that links to an issue
- **Approach**: Keep inline markers, valid when they name an issue.
- **Pros**: Debt is visible beside the code; works in projects without a list.
- **Cons**: Opening an issue is not an approval, and an agent can do it alone.
- **Why not chosen**: The owner requires approved exceptions to be in a list the owner controls.

## Agreed Approach

Alternative A, chosen by the owner: `coding-standards` stops allowing comments, because they usually rationalise or cover up a problem, and an approved exception must be in the owner's list.

## Key Decisions

- JSDoc describes the contract with the caller, including units, preconditions and visible side effects. The narrower wording (behaviour, parameters, result and errors only) was not chosen. This settles the open question of #278.
- The list replaces every inline justification. Recording an approval in an issue, proposed earlier for projects without a list, is dropped.
- `// SAFETY:` gets no standing exception.
- The owner sees the exact diff of every file outside the repository before it is saved. The affected skills are not under version control, so they are backed up first.
- This repository is public: the change records a summary in English of the outside edits, not their full diff.

## Open Questions

None.
