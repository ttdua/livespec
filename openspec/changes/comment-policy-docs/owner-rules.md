# Owner rules changed outside this repository

These files are on the owner's machine and are not part of the pull request. The owner approved the full diff on 2026-12-23, before it was saved.

- Backup: `~/.agents/backups/comment-policy-docs/original/`, with paths relative to `~`. To roll back, copy the files from there.
- Checks: `check-structure.ts` and `check-ddd.ts` report the same violations as before; only the text of the `{@html}` message differs.

| File, relative to `~` | What changed |
|---|---|
| `.pi/agent/AGENTS.md` | A limit left on purpose goes to an issue instead of a `shortcut:` comment; a new rule forbids comments in production code |
| `.pi/agent/agents/code-reviewer.md` | An explanatory, `shortcut:` or TODO comment in production code is a finding, with or without an issue |
| `.agents/skills/codebase-audit/SKILL.md` | Same as `code-reviewer.md` |
| `.agents/skills/coding-standards/SKILL.md` | Holds the full comment policy, which wins over every other skill; the rule and the examples that asked for explanatory comments are gone |
| `.agents/skills/svelte-coding-standards/SKILL.md` | Yields to the comment policy; the exceptions it lists need no comment, any other needs the owner-approved list |
| `.agents/skills/svelte-coding-standards/references/remote-functions.md` | Same rule for the exceptions to R1 |
| `.agents/skills/svelte-coding-standards/references/enforcement.md` | The route allow-list is the owner-approved list, not a comment |
| `.agents/skills/svelte-coding-standards/references/patterns.md` | Explanations moved from code comments to prose |
| `.agents/skills/svelte-coding-standards/references/project-structure.md` | Explanations moved from code comments to prose |
| `.agents/skills/svelte-coding-standards/scripts/check-structure.ts` | The `{@html}` message names the owner-approved list; the marker only mutes the script |
| `.agents/skills/tauri-rust-standards/SKILL.md` | `unsafe` needs an approved exception; its invariant goes in a `# Safety` doc section |
| `.agents/skills/ddd-standards/scripts/check-ddd.ts` | The header says that the `ddd-allow:` marker mutes a line and approves nothing |
| `.agents/skills/ddd-standards/references/example-ts.md` | Explanations moved from code comments to prose |
| `.agents/skills/ddd-standards/references/tactical-patterns.md` | Explanations moved from code comments to prose |

Treated as third-party and not edited: `rust-*`, `golang-*`, `svelte-core-bestpractices`, `svelte-code-writer`, `tui-design` and `design-taste-frontend`. Some of them still ask for explanatory comments; `coding-standards` overrides them.
