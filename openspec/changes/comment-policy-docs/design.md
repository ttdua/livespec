## Context

`brainstorm.md` holds the policy and the list of places that contradict it. This document covers how the repository states it and how files outside the repository are changed safely.

- `AGENTS.md` is one bullet per convention, and `tests/repo/agents-md.test.ts` checks it by looking for phrases anywhere in the file.
- The affected skills under `~/.agents/skills` are untracked in a repository that is on a detached HEAD, so git cannot restore them.
- `svelte-coding-standards` says it wins over `coding-standards` in a conflict.
- #280 and #285 run later and may change the registry's path and accepted kinds.

## Goals / Non-Goals

**Goals:**
- One place holds the full policy for every project: `coding-standards`. `AGENTS.md` states it for contributors who do not have the owner's skills.
- A failed or rejected edit outside the repository leaves the live files as they were.

**Non-Goals:**
- Checking the content of comments or JSDoc (#285).
- Changing what `check-ddd.ts` and `check-structure.ts` detect or suppress. Only their text changes. The allow markers keep working; the text says that the marker mutes the script and that the approval is the list entry, which the script does not check.

## Decisions

**One `AGENTS.md` bullet, tested as one bullet.** The test finds the line that starts with `- Comments:` and checks phrases inside it. Words such as "issue" and "Test code" already occur elsewhere in the file, so a search over the whole file would pass without the policy. Alternative: a separate section; not chosen because all conventions are bullets.

**`AGENTS.md` names `lint/exceptions.json` as the list.** It is the registry that exists. The bullet also says that it takes only suppressions until #285, so nobody adds an entry that fails `task lint` as stale. #280 and #285 update the bullet if they change the path or the kinds.

**Narrower skills yield on comments only.** `coding-standards` says it is the main source only when no narrower skill applies, and the Svelte skill says that it wins. Both sentences get one exception for the comment policy. Removing the sentence would change unrelated precedence.

**Examples follow the policy too.** Agents copy examples, so comments that justify code are removed from the owner's skill examples. Labels that belong to the document (`// PASS`, `// FAIL`, a file name above a snippet) stay, and `coding-standards` says they are not code to copy.

**`unsafe` invariants go in a `# Safety` doc section** of the function that contains the block, because a block is not a declaration and cannot carry a doc comment.

**Edits outside the repository go through a staged copy.** Backup, edit the copy, show the owner the diff, then save after approval. Before saving, each live file is compared with its backup; if another session changed it, saving stops. Alternative: edit in place and show the diff afterwards; not chosen because #278 requires the diff first.

**The record is a summary.** `owner-rules.md` in the change directory lists each file, what changed and the approval date. The repository is public, so the diff itself is not committed.

## Risks / Trade-offs

- [The policy is stated before anything enforces it] → #285 enforces it; until then review does.
- [Third-party Rust and Go skills still ask for "why" comments] → `coding-standards` names the policy as the winner over every skill.
- [Projects that enable clippy's `undocumented_unsafe_blocks` need a `// SAFETY:` comment] → that comment needs an entry in the owner's list; no standing exception.
- [Whether some skills are owner-maintained is unclear: `rust-*` and `tui-design` have no recorded source] → treated as third-party and listed for the owner at the diff gate.
- [A phrase test proves the policy is present, not that it is well worded] → the owner reviews the wording at the gates.

## Migration Plan

1. The repository part ships in the PR.
2. The outside part applies when the owner approves the diff, independent of the merge.
3. Rollback: revert the PR; copy the files back from `~/.agents/backups/comment-policy-docs/original/`, which keeps paths relative to `$HOME`.

## Open Questions

None.
