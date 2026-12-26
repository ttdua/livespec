# cpu-independent-tests Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Unit tests no longer pay for the first run of scripts they write, and a guard keeps it so.

**Architecture:** Fakes and hooks become committed scripts that read their data from the environment or from a file beside the link that starts them. Two lexical scans in a new file refuse the old pattern. The idle stream tests get a reader that keeps the reason a stream stopped.

**Tech Stack:** Bun 1.5.0 test runner, TypeScript, POSIX `sh`, git.

## Global Constraints

- No timeout is raised and no retry is added.
- No production code, dependency or `Taskfile.yml` change.
- English for code, comments and commits. Run `bun fmt --no-script <files>` before each commit.
- Committed scripts have mode 755 in git (`git ls-files -s` shows `100755`).
- Run single files with `bun test --timeout=30000 ./<file>`, the limit `task test:unit` uses.

## Review Focus

Each line has a test in the task named.

- A changed `cargo` call in `scripts/release-preflight.sh`: the fake must refuse it, not answer (Task 1).
- A hook folder with a space or a non-ASCII letter, a relative one, and one checked out into a new worktree: the hook still writes its mark (Task 2, existing cases).
- A stream frame that arrives in two chunks is counted once (Task 3).
- A server killed by a signal has no exit code; the message must name the signal (Task 3).
- A call of `chmod` that restores the access to a folder is not reported (Task 4).

---

## Contracts

All are test support; none is public.

| Name | new / modified | Shape | public |
|---|---|---|---|
| `tests/repo/fixtures/release-preflight/gh` | new | script; env `FAKE_GH_LOG` (arguments are appended), `FAKE_GH_CHECK_RUNS` (file to print) | no |
| `tests/repo/fixtures/release-preflight/cargo` | new | script; env `FAKE_CRATE_VERSION`; exit 64 on other arguments than `metadata --no-deps --format-version 1` | no |
| `tests/repo/fixtures/task-stubs/{e2e,bunx,bun}` | new | scripts, output as the stubs written today | no |
| `packages/repo-git/tests/fixtures/hooks/{mark,fail}.sh` | new | hook scripts; `mark.sh` reads the target from `.mark` beside its link | no |
| `installMarkingHooks` | new | `(folder: string, mark: string, names: readonly string[]) => void` | no |
| `redirectMarkingHooks` | new | `(folder: string, mark: string) => void` | no |
| `installFailingHook` | new | `(folder: string, name: string) => void` | no |
| `StreamEnd` | new | `{ readonly how: "ended" \| "failed"; readonly afterMs: number; readonly error?: string }` | no |
| `WatchedStream` | new | `{ readonly seen: { data: number; comments: number; end: StreamEnd \| undefined }; cancel(): Promise<void> }` | no |
| `watchStream` | new | `(response: Response) => WatchedStream` | no |
| `serverState` | new | `(proc: Pick<Bun.Subprocess, "exitCode" \| "signalCode">, stderr: string) => string` | no |
| `writeThenExec` | modified (moved, wider) | `(_file: string, source: string) => number[]` | no |
| `injectedDeadlines` | modified (sees more) | `(_file: string, source: string) => number[]` | no |
| `callsCargo` | new | `(shell: string) => boolean` | no |
| `cargoRuns` | new | `(source: string, cargoScripts: readonly string[]) => number[]` | no |
| `WRITTEN_PROGRAM_ALLOWED`, `CARGO_ALLOWED` | new | `readonly Reasoned[]` | no |

---

## Task 1: Repository tests use committed scripts — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `tests/repo/fixtures/release-preflight/gh`, `tests/repo/fixtures/release-preflight/cargo`
- Create: `tests/repo/fixtures/task-stubs/e2e`, `tests/repo/fixtures/task-stubs/bunx`, `tests/repo/fixtures/task-stubs/bun`
- Modify: `tests/repo/release-preflight.test.ts`, `tests/repo/journeys.test.ts`

The existing cases are the safety net: their names and assertions do not change.

- [ ] **Step 1: Write the failing test** in `release-preflight.test.ts`

```ts
const FAKES = join(ROOT, "tests/repo/fixtures/release-preflight");

test("the fake cargo refuses arguments the script does not use", async () => {
  const env = scrubbedEnv({ FAKE_CRATE_VERSION: "0.2.0" });
  const { code, stderr } = await run([join(FAKES, "cargo"), "metadata"], ROOT, env);
  expect(code).toBe(64);
  expect(stderr).toContain("unexpected arguments: metadata");
});
```

- [ ] **Step 2:** Run `bun test --timeout=30000 ./tests/repo/release-preflight.test.ts`. Expected: FAIL, the program does not exist.
- [ ] **Step 3: Add the two fakes** (mode 755)

```sh
#!/bin/sh
echo "$*" >> "$FAKE_GH_LOG"
cat "$FAKE_GH_CHECK_RUNS"
```

```sh
#!/bin/sh
[ "$*" = "metadata --no-deps --format-version 1" ] || {
  echo "fake cargo: unexpected arguments: $*" >&2
  exit 64
}
printf '{"packages":[{"name":"other","version":"9.9.9"},{"name":"pi-acp","version":"%s"}]}\n' "$FAKE_CRATE_VERSION"
```

- [ ] **Step 4: Replace `fixture(options)` by `preflight(options: Options): Promise<Outcome>`**
  - `beforeAll` creates one repository in a temp folder: an empty commit on `main`, `refs/remotes/origin/main` at it, then a branch `side` with a second empty commit. It keeps both SHAs.
  - `onMain: false` passes the SHA of `side`; otherwise the SHA of `main`. No crate is written.
  - Each call makes its own temp folder for the check-run JSON, the `gh` log and `GITHUB_OUTPUT`, puts `FAKES` first in `PATH`, and sets the three `FAKE_` variables.
  - `parentEnv` still goes through `scrubbedEnv`. Delete `writeFakeGh`.
- [ ] **Step 5:** Run the file. Expected: 8 pass, 0 fail.
- [ ] **Step 6: Move the three stubs of `runStubbed`** to `tests/repo/fixtures/task-stubs/` (mode 755). `e2e` is `exit 0`; `bunx` and `bun` hold the shell text `writeExecutable` writes today, unchanged. `runStubbed` links `node_modules/.bin/e2e` to the stub with `symlink`, and puts the stub folder first in `PATH` instead of `<root>/stubs`. Delete `writeExecutable`.
- [ ] **Step 7:** Run `bun test --timeout=30000 ./tests/repo/journeys.test.ts`. Expected: 45 pass, 0 fail.
- [ ] **Step 8:** Check the modes with `git add tests/repo && git ls-files -s tests/repo/fixtures/release-preflight tests/repo/fixtures/task-stubs`. Expected: five lines, each `100755`.
- [ ] **Step 9: Commit** `test(repo): use committed fakes for the preflight and journey task tests`

---

## Task 2: Git hook tests use committed hooks — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/repo-git/tests/fixtures/hooks/mark.sh`, `packages/repo-git/tests/fixtures/hooks/fail.sh`
- Create: `packages/repo-git/tests/support/hooks.ts`
- Test: `packages/repo-git/tests/support/hooks.test.ts`
- Modify: `packages/repo-git/tests/project-hooks.test.ts`, `packages/repo-git/tests/git-cli/exec.test.ts`

- [ ] **Step 1: Write the failing test** `support/hooks.test.ts`

```ts
afterEach(cleanupTemp);

const start = (hook: string) => Bun.spawnSync([hook]).exitCode;

test("a marking hook adds its own name to the mark, also after a redirect", () => {
  const root = makeTemp();
  const folder = join(root, "project hooks é");
  const [first, second] = [join(root, "first"), join(root, "second")];
  installMarkingHooks(folder, first, ["pre-commit", "post-merge"]);
  expect(start(join(folder, "pre-commit"))).toBe(0);
  redirectMarkingHooks(folder, second);
  expect(start(join(folder, "post-merge"))).toBe(0);
  expect(readFileSync(first, "utf8")).toBe("pre-commit\n");
  expect(readFileSync(second, "utf8")).toBe("post-merge\n");
});

test("a hook without its mark file fails, and so does a failing hook", () => {
  const folder = makeTemp();
  installMarkingHooks(folder, join(folder, "ran"), ["pre-commit"]);
  rmSync(join(folder, ".mark"));
  installFailingHook(folder, "commit-msg");
  expect(start(join(folder, "pre-commit"))).not.toBe(0);
  expect(start(join(folder, "commit-msg"))).toBe(1);
});
```

- [ ] **Step 2:** Run it. Expected: FAIL, `./hooks.ts` is missing.
- [ ] **Step 3: Add the scripts** (mode 755). `fail.sh` is `exit 1`. `mark.sh`:

```sh
#!/bin/sh
read -r mark < "${0%/*}/.mark" && echo "${0##*/}" >> "$mark"
```

- [ ] **Step 4: Implement the three functions** of `support/hooks.ts` (see Contracts). Each hook is a `symlinkSync` to the script by its absolute path; `redirectMarkingHooks` writes `<mark>\n` to `<folder>/.mark`. The folder is created when missing. An existing hook name must fail, so nothing can write through a link into the committed script.
- [ ] **Step 5:** Run it. Expected: 2 pass.
- [ ] **Step 6: Change `project-hooks.test.ts`.** Delete `writeHook` and `writeMarkingHooks`. Call `installMarkingHooks` where `writeMarkingHooks` was called, and `installFailingHook(folder, "pre-commit")` for the two `exit 1` hooks. Leave `installLefthookHooks` as it is. In "a relative folder of a new worktree is its own, not the one of the clone", commit a `post-checkout` that marks `s.mark`, then call `redirectMarkingHooks(folder, s.plantedMark)` on the clone and assert:

```ts
must(await addWorktree(s, "change"));
expect(takeRan(s.mark)).toEqual(["post-checkout"]);
expect(takeRan(s.plantedMark)).toEqual([]);
```

- [ ] **Step 7: Change `commit()` in `git-cli/exec.test.ts`** to `installMarkingHooks(hooks, mark, ["pre-commit"])`. Leave `hostileHome` as it is: its program must not run.
- [ ] **Step 8:** Run both files. Expected: 6 pass for `exec.test.ts`. For `project-hooks.test.ts` 15 pass, or 13 pass and 2 skip where `lefthook` is not on `PATH`.
- [ ] **Step 9:** Check the modes with `git add packages/repo-git && git ls-files -s packages/repo-git/tests/fixtures/hooks`. Expected: two lines, each `100755`.
- [ ] **Step 10: Commit** `test(repo-git): link the project hook tests to committed hooks`

---

## Task 3: Idle stream tests say why a stream stopped — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `tests/web/support/stream-watch.ts`
- Test: `tests/web/support/stream-watch.test.ts`
- Modify: `tests/web/live/idle-stream.test.ts`

- [ ] **Step 1: Write the failing tests**, over a `ReadableStream<Uint8Array>` the test feeds through its controller. Texts are enqueued as `new TextEncoder().encode(text)`. After the feed wait one `setImmediate`.

| Test | Feed | Expected |
|---|---|---|
| counts data and comment frames, also when a frame arrives in two chunks | `"data: 1\n\n: heart"`, then `"beat\n\ndata: 2\n\n"` | `seen` equals `{ data: 2, comments: 1, end: undefined }` |
| names a stream the server ended | `controller.close()` | `seen.end` equals `{ how: "ended", afterMs: expect.any(Number) }` |
| keeps the error of a stream that broke | `controller.error(new Error("socket closed"))` | `seen.end` equals `{ how: "failed", afterMs: expect.any(Number), error: "Error: socket closed" }` |

```ts
test.each([
  [{ exitCode: null, signalCode: null }, "", "server running; stderr: empty"],
  [{ exitCode: 1, signalCode: null }, "boom\n", "server exited (1); stderr: boom"],
  [{ exitCode: null, signalCode: "SIGKILL" as const }, "", "server exited (SIGKILL); stderr: empty"],
])("describes a server process %j", (proc, stderr, expected) => {
  expect(serverState(proc, stderr)).toBe(expected);
});
```

- [ ] **Step 2:** Run `bun test ./tests/web/support/stream-watch.test.ts`. Expected: FAIL, the module is missing.
- [ ] **Step 3: Implement `watchStream` and `serverState`** (see Contracts). Start from `watch()` in `idle-stream.test.ts`: same frame counting, but `seen.closed` becomes `seen.end`, and a failed read is kept instead of being turned into an end.
- [ ] **Step 4:** Run it. Expected: 6 pass.
- [ ] **Step 5: Use both in `idle-stream.test.ts`.** Delete `watch()`. In all three tests replace `expect(<stream>.seen.closed).toBe(false)` by the line below, and make it the first assertion after the wait, so a stopped stream is reported before a low heartbeat count (Bun prints the received `end` below the message):

```ts
expect(stream.seen.end, serverState(server.proc, server.out.stderr)).toBeUndefined();
```

- [ ] **Step 6:** Run `bun test --timeout=30000 ./tests/web/live/idle-stream.test.ts` (needs `task build:web`; takes about 132 s, because it waits past the 120 s idle limit). Expected: 3 pass.
- [ ] **Step 7: Commit** `test(web): report why an idle live stream stopped`

---

## Task 4: Guards — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `tests/repo/executable-scan.ts`, `tests/repo/executable-allow-list.ts`
- Test: `tests/repo/executable-scan.test.ts`
- Modify: `tests/repo/determinism-scan.ts` (remove `writeThenExec`, `EXECUTABLE_BITS` and the R3 lines of the header), `tests/repo/test-determinism.test.ts`

> **Changed by the reviews of this task.** An argument list counts as any argument of a call, not only the first; `cargo`, `chmod` and a script path also count as the program of a spawn or exec call; `callsCargo` sees a path and a quoted name; R14 reads `tests/repo/**/*.ts` and `scripts/**/*.sh`; `determinism-scan.ts` exports `enclosingOpen`. The reasons are in `apply.md`. The test file has 42 cases, and the header of `executable-scan.ts` is the current list of what is not seen. The steps below are the plan as it was approved.

- [ ] **Step 1: Write the failing tests.** Move the `writeThenExec` cases of `test-determinism.test.ts` into the new file as rows of these tables.

| `writeThenExec` case | Source | Lines |
|---|---|---|
| a script the test spawns | `await chmod(script, 0o755);\nBun.spawn([script]);` | `[1]` |
| a git hook | `writeFileSync(join(hooks, "pre-commit"), "");\nchmodSync(join(hooks, "pre-commit"), 0o755);` | `[2]` |
| a written file with an executable mode | `writeFileSync(path, "", { mode: 0o755 });` | `[1]` |
| a file Bun wrote | `await Bun.write(path, "");\nawait chmod(path, 0o755);` | `[2]` |
| a chmod command | `Bun.spawnSync(["chmod", "+x", path]);` | `[1]` |
| a chmod command with an octal mode | `Bun.spawnSync(["chmod", "755", path]);` | `[1]` |
| a chmod command with a path and a flag | `Bun.spawnSync(["/bin/chmod", "-R", "u+rwx", path]);` | `[1]` |
| a chmod shell command | ``await Bun.$`chmod +x ${path}`;`` | `[1]` |
| a file that is not executable | `await writeFile(f, "");\nawait chmod(f, 0o600);` | `[]` |
| a folder whose access is restored | `chmodSync(folder, 0o755);` | `[]` |
| a folder that a later command gets as an argument | `await chmod(home(), 0o755);\nBun.spawnSync(["/bin/chmod", "-N", join(home(), "x")]);` | `[]` |
| a folder named like a file that another function writes | `async function file(path) {\n  await writeFile(at(path), "");\n}\nasync function reopen(path) {\n  await chmod(at(path), 0o755);\n}` | `[]` |
| an executable that another program replaces | `chmodSync(f, 0o755);\nBun.spawn([other]);` | `[]` |
| a chmod command that adds no execute bit | ``await Bun.$`chmod -R u+w ${root}`;`` | `[]` |
| a chmod command without an execute bit | `Bun.spawnSync(["chmod", "644", path]);` | `[]` |
| a mention in a comment | `// Bun.spawnSync(["chmod", "+x", path])` | `[]` |

| `cargoRuns` case, with `cargoScripts = ["scripts/release.sh"]` | Source | Lines |
|---|---|---|
| cargo as the program | `Bun.spawn(["cargo", "metadata"]);` | `[1]` |
| cargo through a local helper | `await run(["cargo", "metadata"], dir);` | `[1]` |
| a cargo shell command | ``await Bun.$`cargo metadata`;`` | `[1]` |
| a cargo command picked by its prefix | `cmds.filter((c) => c.startsWith("cargo clippy"));` | `[1]` |
| a script that runs cargo | `const SCRIPT = join(ROOT, "scripts/release.sh");` | `[1]` |
| a fake cargo named by its path | `run([join(FAKES, "cargo"), "metadata"], ROOT);` | `[]` |
| an expected command | `expect(cmds).toEqual(["cargo fmt --all"]);` | `[]` |
| an expected argument list | `expect(argv).toEqual(["cargo", "fmt"]);` | `[]` |
| the name of a script in an assertion | `expect(text).toContain("scripts/release.sh");` | `[]` |
| a script that does not run cargo | `Bun.spawn(["scripts/other.sh"]);` | `[]` |
| a mention in a comment | `// Bun.spawn(["cargo", "metadata"])` | `[]` |

One more test, "callsCargo ignores a comment": `callsCargo("x=$(cargo metadata)\n")` is `true`; `callsCargo("# cargo metadata\necho x\n")` is `false`.

- [ ] **Step 2:** Run `bun test ./tests/repo/executable-scan.test.ts`. Expected: FAIL, the module is missing.
- [ ] **Step 3: Implement the scans** over the tokens of `scanSource`. Rules the tables do not fix:
  - Two paths are the same when the token text of the first argument is the same (`join(hooks,"pre-commit")`). A write counts only for a later `chmod` inside the block that holds the write: the same text in another function is another path.
  - "Runs later" means that the path is the program of a later `spawn`, `spawnSync`, `execFile`, `execFileSync`, `exec` or `execSync` call: its first argument, or the first item of its argument list. A path that is only passed to another program does not count.
  - For a `chmod` command, join the leading string literals of the argument list with spaces (`chmod +x`) and match them, or the text of the shell template, with:

```ts
const ADDS_EXECUTE =
  /^(?:\S*\/)?chmod\s+(?:-\S+\s+)*(?:[ugoa]*\+[rwst]*x|[0-7]?(?=[0-7]{3}\b)[0-7]*[1357])/;
```

  - `cargoRuns` counts exactly three forms. The call around a string is found by walking back over balanced parentheses.
    1. The string is `cargo` and is the first item of an array that is the first argument of a call. A callee that starts with `to` and a capital letter is a matcher and does not count.
    2. The string or template starts with `cargo ` and is the template of `Bun.$` or an argument of `startsWith`.
    3. The string ends with one of `cargoScripts` and is an argument of `join`, `resolve` or one of the calls above.
  - The file header lists what is not seen: a path written under one name and made executable under another, a write in an inner block that has closed, a mode in a constant, a mode set with `=` or `+X`, a write in another file, a copied executable, a command built from variables, a string split into words, and a script path joined from parts.
- [ ] **Step 4:** Run it. Expected: 28 pass.
- [ ] **Step 5: Use the scans as rules** in `test-determinism.test.ts`. The allow-lists are empty for now.
  - R3 keeps its name and `SHARED_SOURCES`, and reconciles with `WRITTEN_PROGRAM_ALLOWED` as R1 does with `TIMER_ALLOWED`.
  - New test `"R14: tests in tests/repo run no cargo"`: sources `tests/repo/*.ts`; `cargoScripts` are the files of `scripts/*.sh` whose text passes `callsCargo`. It first asserts `expect(cargoScripts).toContain("scripts/release-preflight.sh")`, so the rule cannot go blind.
- [ ] **Step 6:** Run `bun test --timeout=30000 ./tests/repo/test-determinism.test.ts`. Expected: R3 and R14 fail and name exactly the seven entries of the next step. Any other line means Task 1 or 2 is incomplete; do not list it.
- [ ] **Step 7: Fill `executable-allow-list.ts`** (count 1 each)

| List | File | Line | Reason |
|---|---|---|---|
| `WRITTEN_PROGRAM_ALLOWED` | `packages/repo-git/tests/contains-work.test.ts` | `chmodSync(driver, 0o755);` | merge driver that must not run |
| | `packages/repo-git/tests/git-cli.test.ts` | `Bun.spawnSync(["chmod", "+x", join(hooks, "pre-push"), monitor]);` | hook and monitor that must not run |
| | `packages/repo-git/tests/git-cli/exec.test.ts` | `chmodSync(program, 0o755);` | monitor that must not run |
| | `packages/session-pool/tests/acp/smoke/support.test.ts` | `await chmod(node, 0o755);` | only looked up in `PATH`, never started |
| | `packages/skills/tests/adapters/fetch/git.test.ts` | `await chmod(program, 0o755);` | program of the home git config that must not run |
| `CARGO_ALLOWED` | `tests/repo/release-preflight.test.ts` | `const SCRIPT = join(ROOT, "scripts/release-preflight.sh");` | runs with the fake `cargo` of its fixtures first in `PATH` |
| | `tests/repo/rust-rules.test.ts` | `.tasks["lint:rust"].cmds.filter((command) => command.startsWith("cargo clippy"));` | what Clippy refuses is what the test checks |

- [ ] **Step 8:** Run both files of `tests/repo`. Expected: all pass.
- [ ] **Step 9:** Check that a stale entry fails: remove one listed line's `chmod` locally, run R3, expect it to name the entry as stale, then restore the file.
- [ ] **Step 10:** Run `task lint`. Expected: exit 0.
- [ ] **Step 11: Commit** `test(repo): refuse tests that write programs or run cargo`

---

## Task 5: Acceptance under load — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3, Task 4, Task 6

**Files:** none in the repository; the results go to `apply.md`.

- [ ] **Step 1: Run both series under load**, in one shell, so the CPU job lives as long as the runs. Save this as a scratch file outside the repository and run it with `bash` from the worktree.

```bash
set -u
log=$(mktemp -d); burners=()
trap 'kill "${burners[@]}"' EXIT
for i in $(seq 20); do yes > /dev/null & burners+=($!); done
state() { echo "load $(uptime | sed 's/.*averages*: //'), $(jobs -r | wc -l) CPU jobs"; }
for run in 1 2 3; do
  state
  task test:unit > "$log/unit-$run.log" 2>&1 || { echo "unit run $run FAILED: $log"; exit 1; }
  grep -E ' (pass|fail)$' "$log/unit-$run.log"
done
for run in $(seq 20); do
  bun test --timeout=30000 ./tests/repo/web-typecheck.test.ts > "$log/web-$run.log" 2>&1 \
    || { echo "web run $run FAILED: $log"; exit 1; }
  grep -E '^Ran' "$log/web-$run.log"
done
state
echo "ALL PASSED"
```

- [ ] **Step 2: Check the output.** Expected: `ALL PASSED`, `0 fail` three times, 20 `Ran` lines, and 20 CPU jobs in every `load` line. Record the load averages and the slowest web type check. A failure ends the series: find its cause before a new one, and do not raise a limit.
- [ ] **Step 3:** Without the CPU job, run `task check`. Expected: exit 0.
- [ ] **Step 4:** Run `git diff main -- tests packages | grep -nE '^\+.*(timeout|retry)'`. Expected: no line that raises a limit or adds a retry. `tests/repo/timeout-baseline.json` is unchanged.

---

## Task 6: Tests that failed in the acceptance runs — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 4

Added after the first acceptance runs, with the user's approval. It runs before Task 5, which is then repeated.

**Files:**
- Modify: `tests/web/session-pool-acceptance.test.ts`, `packages/model-pools/tests/server/model-pools.e2e.test.ts`, `packages/mcp-library/tests/server/check.test.ts`
- Modify: `tests/repo/determinism-scan.ts` (`injectedDeadlines` and the R6 lines of the header)
- Test: `tests/repo/test-determinism.test.ts` (`describe("injectedDeadlines")`)

- [ ] **Step 1: Write the failing scan tests**

| Case | Test case body | Expected |
|---|---|---|
| flags a numeric limit of a real agent probe | `createModelPools({ probe: createAcpProbe(), probeTimeoutMs: 10_000 });` | its line |
| flags a numeric limit of a real MCP probe | `setup({ probe: sdkMcpProbe({ logger }), checkTimeoutMs: 8000 });` | its line |
| accepts a real probe on manual timers | `createModelPools({ probe: createAcpProbe({ timers: new ManualTimers() }), probeTimeoutMs: 10_000 });` | `[]` |
| accepts a limit forwarded to a fake probe | `createModelPools({ probe: scriptedProbe(), probeTimeoutMs: 1234 });` | `[]` |

- [ ] **Step 2:** Run `bun test --timeout=30000 ./tests/repo/test-determinism.test.ts`. Expected: the two "flags" cases fail.
- [ ] **Step 3: Extend `injectedDeadlines`.** In a test case without `ManualTimers` that calls `createAcpProbe(` or `sdkMcpProbe(`, it reports each `probeTimeoutMs:` or `checkTimeoutMs:` followed by a digit, whatever the case asserts. Say so in the R6 lines of the header, and that a limit in a constant or a probe made by a helper outside the test case is not seen.
- [ ] **Step 4:** Run it. Expected: the new cases pass, and R6 fails naming exactly `model-pools.e2e.test.ts` (`probeTimeoutMs: 10_000,`) and `check.test.ts` (`checkTimeoutMs: 8000,`). Do not list them.
- [ ] **Step 5: Fix both.** `model-pools.e2e.test.ts`: `createAcpProbe({ timers: new ManualTimers() })`, no `probeTimeoutMs`, and `expect(checked).toMatchObject({ ok: true, value: { ok: true } })`, so a failure prints its code. `check.test.ts`, "checks through the SDK probe": the library that must succeed gets `sdkMcpProbe({ logger: noopLogger, timers: new ManualTimers() })` and no `checkTimeoutMs`. The one for the silent server keeps 200 ms and gets its own `sdkMcpProbe({ logger: noopLogger })`, because that deadline must fire.
- [ ] **Step 6: Change "Restart delivers unread Inputs once".** `startOnFake` also returns `changeId`. Replace the wait for the first prompt and the `Bun.sleep(100)` by one `until(..., "both Inputs read and the session idle", 2000)` (2000 tries; the review found that 5000 exceed the limit of the test). Its condition: `inputState` of both Inputs is `read`, both texts are in `sentTexts(second)` (added by the review), and `listSessions({ changeId })` shows the session `idle`. All assertions after it stay.
- [ ] **Step 7:** Run the four test files. Expected: all pass, R6 included.
- [ ] **Step 8:** Check that an Input sent twice still fails: in the test only, append a second `session/prompt` record with the text `first held` to the `second` record file after the wait; expect the length assertion to fail; remove it.
- [ ] **Step 9:** Run `task lint`. Expected: exit 0.
- [ ] **Step 10: Commit** `test: wait for what the restart, model pool and MCP tests check`

---

## Scenario → test

All in `tests/repo/`. "R*n*" is the repository rule in `test-determinism.test.ts`, "scan" the named case in `executable-scan.test.ts`.

New or changed:

- Write then exec is refused → scan "a script the test spawns"; R3
- Written git hook is refused → scan "a git hook"; R3
- Written program made executable by a command is refused → scan "a chmod command", "a chmod command with an octal mode"; R3
- Program written with an executable mode is refused → scan "a written file with an executable mode"; R3
- Program that must not run is allowed with a reason → R3 with `WRITTEN_PROGRAM_ALLOWED`; `reconcile` "names a stale entry"
- Restored folder access is accepted → scan "a folder whose access is restored", "a folder that a later command gets as an argument"
- Cargo in a repository test is refused → scan "cargo as the program"; R14
- Cargo through a repository script is refused → scan "a script that runs cargo"; R14
- Listed cargo run is accepted → R14 with `CARGO_ALLOWED`; `reconcile` "names a stale entry"
- Wall-clock limit of a real probe is refused → `injectedDeadlines` "flags a numeric limit of a real agent probe", "... of a real MCP probe"; R6
- Limit forwarded to a fake probe is accepted → `injectedDeadlines` "accepts a limit forwarded to a fake probe"

Unchanged, covered by existing tests, in `test-determinism.test.ts` unless named:

- New meaning-carrying timer is refused → `meaningTimers`; R1
- Navigation outside openPage is refused → `bareNavigations`; R11
- Own web build in a test is refused → `ownWebBuilds`; R7
- Freed port is refused → `freedPortCalls`; R2
- Unexplained timeout raise is refused → `timeoutOverrides`; R4
- Stale baseline entry is refused → `reconcile` "names a stale entry"; R4
- Fixture modes run at the default timeout → R4
- Wall-clock deadline in a timeout test is refused → `injectedDeadlines` "flags a numeric deadline with a timeout assertion"; R6
- Injected deadline is accepted → `injectedDeadlines` "accepts an injected ManualTimers"
- Deadline through a helper is refused → `injectedDeadlines through a helper` "flags the deadline whatever outcome the test asserts"
- Deadline through a helper is accepted with manual timers → `injectedDeadlines through a helper` "accepts a test case that injects ManualTimers"
- Timeout-only test is allowed with a reason → R6 with `DEADLINE_ALLOWED`
- Nested task that may rebuild is refused → `nestedWebBuilds`; R7
- Stale build stops the nested task → `prepared-build.test.ts`
- Timer in a test helper outside the usual folders is refused → R1
- Guard pattern without files is refused → `helpers.test.ts` "rejects when one pattern matches nothing"
- Readiness check before hydration is refused → `earlyReadyChecks`; R13
