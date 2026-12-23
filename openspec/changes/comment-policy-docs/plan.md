# Comment Policy Docs Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Every rule that contributors and agents read forbids explanatory comments in production code and points to the owner-approved exception list.

**Architecture:** `AGENTS.md` states the policy in one bullet, and a repository test checks that bullet. The owner's rules outside the repository are edited in a staged copy, approved as a diff, then saved; the change keeps a summary.

**Tech Stack:** Markdown, `bun:test`, go-task.

## Global Constraints

- English in the repository. The global agent rules and the Vietnamese skills stay in Vietnamese; `codebase-audit`, `code-reviewer.md` and the scripts stay in English.
- Do not edit `lint/`, `scripts/lint/`, `.oxlintrc.json` or production code (#280, #285, #286).
- Do not edit third-party skills (`rust-*`, `golang-*`, `svelte-core-bestpractices`, `svelte-code-writer`, `tui-design`, `design-taste-frontend`) or plugin caches.
- The `// timeout:` reason in tests stays.
- Nothing outside the repository is saved before the owner approves the diff. Never commit that diff.
- Never add an exception entry or fill in an approval.
- "The approved list" always means the project's list of exceptions approved by the owner, never a list inside a skill.

## Review Focus

- The policy words appear elsewhere in `AGENTS.md`, not in the bullet: the test must fail. Pinned by reading only the `- Comments:` line (Task 1).
- The bullet is deleted or renamed: the test must fail, not pass on an empty string. Pinned by the `toHaveLength(1)` assertion (Task 1).
- Another session edits a skill between backup and save: saving must stop, not overwrite (Task 2, Step 7).
- An agent reads only a stack skill that claims precedence: it must still find that the comment policy wins (Task 2, Step 3).
- A text edit breaks a gate script used by other projects: its result must stay the same (Task 2, Step 4).

---

## Contracts

None – the change edits prose, one test and message text in two scripts; it declares no type, schema, signature, CLI argument, config key or file format.

---

## Task 1: Comment policy in the repository — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `AGENTS.md` (Conventions section)
- Test: `tests/repo/agents-md.test.ts`

- [ ] **Step 1: Write the failing test** after the "Test location rule" test

```ts
test("Comment policy", () => {
  const rules = agents.split("\n").filter((line) => line.startsWith("- Comments:"));
  expect(rules).toHaveLength(1);
  const [rule = ""] = rules;
  for (const text of [
    "production code holds none",
    "JSDoc on a declaration or member",
    "Rust and Go",
    "for its caller",
    "units and preconditions",
    "visible side effects",
    "never says why the code is written this way",
    "Rename or split",
    "a type or a test",
    "debt goes to an issue",
    "owner-approved entry in `lint/exceptions.json`",
    "approves nothing",
    "never approves its own",
    "tool directives included",
    "Test code is free",
    "configuration files are not covered",
  ]) {
    expect(rule).toContain(text);
  }
});
```

- [ ] **Step 2: Run it**

Run: `bun test tests/repo/agents-md.test.ts`
Expected: FAIL in "Comment policy" with received length 0; the other tests pass.

- [ ] **Step 3: Add this bullet to `AGENTS.md`**, directly after the "Lint is strict for production code" bullet, as one line

```markdown
- Comments: production code holds none. The only documentation in it is JSDoc on a declaration or member (in Rust and Go, doc comments). JSDoc says what the declaration does for its caller: behaviour, parameters (with units and preconditions), result, errors and visible side effects. It never says why the code is written this way, defends a trade-off or records debt. Rename or split code that needs an explanation, or hold the constraint in a type or a test; debt goes to an issue. Any other comment, tool directives included, needs an owner-approved entry in `lint/exceptions.json`, which takes only suppressions until #285, so no plain comment can be approved yet. A reason next to the code approves nothing; an agent proposes an entry, waits, and never approves its own. Test code is free; configuration files are not covered.
```

- [ ] **Step 4: Verify**

Run: `bun test tests/repo/agents-md.test.ts && task lint && task test:unit`
Expected: every command exits 0.

- [ ] **Step 5: Commit**

```bash
git add AGENTS.md tests/repo/agents-md.test.ts
git commit -m "docs(repo-scaffold): state the comment policy for production code (#278)"
```

---

## Task 2: Owner's rules outside the repository — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Normal
**Blocked by:** none

The parent session runs this task itself, because Step 6 needs the owner.

**Files:**
- Create: `openspec/changes/comment-policy-docs/owner-rules.md`
- Modify, outside the repository, relative to `$HOME`:
  - `.pi/agent/AGENTS.md`
  - `.pi/agent/agents/code-reviewer.md`
  - `.agents/skills/coding-standards/SKILL.md`
  - `.agents/skills/svelte-coding-standards/SKILL.md`
  - `.agents/skills/svelte-coding-standards/references/remote-functions.md`
  - `.agents/skills/svelte-coding-standards/references/enforcement.md`
  - `.agents/skills/svelte-coding-standards/references/patterns.md`
  - `.agents/skills/svelte-coding-standards/references/project-structure.md`
  - `.agents/skills/svelte-coding-standards/scripts/check-structure.ts`
  - `.agents/skills/tauri-rust-standards/SKILL.md`
  - `.agents/skills/ddd-standards/scripts/check-ddd.ts`
  - `.agents/skills/ddd-standards/references/example-ts.md`
  - `.agents/skills/ddd-standards/references/tactical-patterns.md`
  - `.agents/skills/codebase-audit/SKILL.md`

- [ ] **Step 1: Back up and stage.** Copy the 14 files, keeping their paths relative to `$HOME`, to `~/.agents/backups/comment-policy-docs/original/` and again to `~/.agents/backups/comment-policy-docs/proposed/`. If `original/` already exists, stop and ask instead of overwriting it. Expected: `diff -r original proposed` prints nothing.

- [ ] **Step 2: Edit `proposed/` — the policy itself**, in `coding-standards/SKILL.md`:
  - Intro: an exception to a default is valid only in the project's list approved by the owner, not through a comment.
  - "Dispatch theo stack", last line (this skill is the main source only when no narrower skill applies): add the exception that the comment policy always applies.
  - "Immutability": remove the example that mutates with a justifying comment.
  - "Comments & docs": replace the section with the seven policy rules of `brainstorm.md`. State that they win over every other skill, third-party ones included, and that labels in skill examples (`// PASS`, `// FAIL`, a file name) are not code to copy.
  - "Code smells" item 5: any comment in production code other than JSDoc is a finding: fix the code, or move the debt to an issue.

- [ ] **Step 3: Edit `proposed/` — the rules that follow it:**

| File | Edit |
|---|---|
| `.pi/agent/AGENTS.md` | "Shortcut" rule: replace the inline `shortcut:` comment with an issue that names the limit and the upgrade trigger; propose the issue when there is none. Add that production code has no comments and point to `coding-standards` |
| `code-reviewer.md`, `codebase-audit/SKILL.md` | A `shortcut:` or TODO comment in production code is a finding, with or without an issue; its limit is still judged at the expected load |
| `svelte-coding-standards/SKILL.md` | "This skill wins" gets the exception: not for the comment policy. The exceptions heading: the listed kinds need no comment; any other needs the approved list |
| `references/remote-functions.md` | R1 exceptions heading: same wording |
| `references/enforcement.md` | The `+page.server.ts` / `+layout.server.ts` allow-list is the approved list, not a comment |
| `references/patterns.md` | Remove the `Not-owned is reported…` comment from the code; move it and the two notes about closures and classes to prose beside the snippets. The JSDoc of `MAX_LIST_REFRESHES` loses `(DoS guard)` |
| `references/project-structure.md` | Move the comments on `runes: true` and `experimental` to prose |
| `scripts/check-structure.ts` | `{@html}` message: needs sanitized input and an entry in the approved list; the `svelte-standards-allow` marker only mutes the script, which does not check the list |
| `tauri-rust-standards/SKILL.md` | `unsafe` needs an entry in the approved list; the invariant goes in the `# Safety` doc section of the function that contains it |
| `ddd-standards/scripts/check-ddd.ts` | Header: the `ddd-allow:` marker mutes the script; the approval is an entry in the approved list, which the script does not check |
| `references/example-ts.md`, `references/tactical-patterns.md` | Move to prose: the trailing comments `remote maps this to 503…` and `bug, not user input`, the JSDoc `Finance has not decided…`, and the explanations after the file names in `domain/fee.ts — …` and `lib.rs: …` |

- [ ] **Step 4: Check the scripts.** Run the original and the proposed version of `check-structure.ts` on `~/Projects/workvps/manage-svelte`, and of `check-ddd.ts` on this repository. Expected: same exit code and same output for each pair, apart from the reworded `{@html}` message.

- [ ] **Step 5: Check the rules.** From `proposed/`, run:

```bash
rg -n -i "comment|shortcut:|SAFETY|-allow" .
```

Expected: every hit forbids a comment, names the approved list, or is unrelated (forge comments, the language rule, a script constant). None asks for or accepts an explanatory comment in production code. Read every comment left in the code examples of the edited files as well, because the search cannot recognise a justification. Then repeat the search over the other directories in `~/.agents/skills` that the owner maintains, to confirm that no file is missing from the list; add one to Step 1 when found. The files of `e2e-army-*` are copied into `e2e/`, which is test code, so they stay.

- [ ] **Step 6: Owner gate.** Show the output of `diff -ru original proposed` in the chat, in full, with the list of skills treated as third-party (Global Constraints), and wait. Apply requested changes to `proposed/` and show the diff again. Continue only on approval.

- [ ] **Step 7: Save.** For each of the 14 files: when the live file differs from `original/`, stop and ask; otherwise copy it from `proposed/`. Check all files before copying the first one. If a copy fails, restore every file already saved from `original/`, report it and stop. Expected afterwards: every live file equals its `proposed/` copy.

- [ ] **Step 8: Record and commit.** Write `owner-rules.md` in English: the approval date, the backup folder, and a table with one row per file (path relative to `~`, what changed). No diff and no quoted rule text.

```bash
git add openspec/changes/comment-policy-docs/owner-rules.md
git commit -m "docs(repo-scaffold): record the owner rules aligned with the comment policy (#278)"
```

---

## Scenario → test

`tests/repo/agents-md.test.ts` unless noted.

- Generated and local files stay untracked → `tests/repo/gitignore.test.ts` (existing)
- Example env file is not ignored → `tests/repo/gitignore.test.ts` (existing)
- AGENTS.md names the commands → "names the commands"
- AGENTS.md names layout and conventions → "names layout and conventions"
- Flaky test rule → "Flaky test rule"
- Test location rule → "Test location rule"
- Comment policy → "Comment policy" (new)
