## Context

`injectedDeadlines` (guard R6) is a lexical scan: it splits a test file into test cases and looks for `timeoutMs: <number>` with a regular expression. A helper call such as `failure({ mode: "x" }, 500)` holds no such text, and its deadline can only be told from other numbers by its position in the helper's parameter list.

## Goals / Non-Goals

**Goals:**
- Find a numeric deadline passed by position to a helper of the same file.
- Keep the existing findings for the direct form unchanged.

**Non-Goals:**
- Following a deadline through a const, a spread, a parameter default, an options object or a helper in another file. The header of `determinism-scan.ts` lists these limits.

## Decisions

**D1. Read the parameter position from tokens.** The scan finds `function name(` and `const name = (` declarations with a parameter named exactly `timeoutMs`, then checks the argument at that position in each call. It uses the tokenizer the timeout scan (R4) already uses. A regular expression was rejected because arguments hold nested objects, calls and arrow functions, whose commas would shift the position.

**D2. Match the exact name `timeoutMs`.** This is the name of the option in every adapter, so the rule is easy to state and to follow. Matching any name that ends in `TimeoutMs` was rejected for this change: the only such helper today is `buildSibling(b, checkTimeoutMs)` in `packages/mcp-library/tests/server/check.test.ts`, whose 200 ms call checks a server that never answers. A helper that names its deadline differently is a known limit.

**D3. Skip method calls.** `api.failure(…)` is not the helper `failure`, so a call after a dot is ignored.

**D4. Reuse the allow-list.** Findings of both forms go through `DEADLINE_ALLOWED`, so a stale entry fails as before.

## Risks / Trade-offs

- [A helper in a shared support file is not seen] → documented limit; the scans read one file at a time.
- [An unusual declaration, for example one with type parameters, is not seen] → documented through the two accepted forms; no such helper exists today.
- [A comparison (`a < b`, `a > b`) inside an argument shifts the position, because `<` and `>` count as brackets for type parameters] → documented limit; no call does this today.
- [The scan looks for the text `ManualTimers`, not for its use] → documented limit; the direct form has worked this way since R6 was added.
- [A legitimate short deadline is refused] → allow-list entry with a reason.
