## 1. State the comment policy in this repository

Blocked by: none

- [x] 1.1 Add a failing test "Comment policy" to `tests/repo/agents-md.test.ts` that checks the policy inside the `- Comments:` bullet
- [x] 1.2 Add the `- Comments:` bullet to the Conventions section of `AGENTS.md`
- [x] 1.3 Run the repository test, `task lint` and `task test:unit`, then commit

## 2. Align the owner's rules outside the repository

Blocked by: none

- [x] 2.1 Back up the affected files and make a staged copy
- [x] 2.2 Edit the staged copy: global agent rules, `coding-standards`, `svelte-coding-standards`, `tauri-rust-standards`, `ddd-standards`, `codebase-audit`, `code-reviewer`
- [x] 2.3 Check that the two gate scripts still give the same result and that no rule still asks for an explanatory comment
- [x] 2.4 Show the owner the full diff and wait for approval
- [x] 2.5 Save the approved files, verify them (restore all of them if a copy fails), and commit the summary `owner-rules.md` in this change
