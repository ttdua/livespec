import type { Reasoned } from "./timer-allow-list";

/** R3 allow-list: executable programs a test writes to prove they do not run, or only looks up. */
export const WRITTEN_PROGRAM_ALLOWED: readonly Reasoned[] = [
  {
    file: "packages/repo-git/tests/contains-work.test.ts",
    line: "chmodSync(driver, 0o755);",
    count: 1,
    reason: "merge driver that must not run",
  },
  {
    file: "packages/repo-git/tests/git-cli.test.ts",
    line: 'Bun.spawnSync(["chmod", "+x", join(hooks, "pre-push"), monitor]);',
    count: 1,
    reason: "hook and monitor that must not run",
  },
  {
    file: "packages/repo-git/tests/git-cli/exec.test.ts",
    line: "chmodSync(program, 0o755);",
    count: 1,
    reason: "monitor that must not run",
  },
  {
    file: "packages/session-pool/tests/acp/smoke/support.test.ts",
    line: "await chmod(node, 0o755);",
    count: 1,
    reason: "only looked up in `PATH`, never started",
  },
  {
    file: "packages/skills/tests/adapters/fetch/git.test.ts",
    line: "await chmod(program, 0o755);",
    count: 1,
    reason: "program of the home git config that must not run",
  },
];

/** R14 allow-list: repository tests that may reach `cargo`. */
export const CARGO_ALLOWED: readonly Reasoned[] = [
  {
    file: "tests/repo/release-preflight.test.ts",
    line: 'const SCRIPT = join(ROOT, "scripts/release-preflight.sh");',
    count: 1,
    reason: "runs with the fake `cargo` of its fixtures first in `PATH`",
  },
  {
    file: "tests/repo/rust-rules.test.ts",
    line: '.tasks["lint:rust"].cmds.filter((command) => command.startsWith("cargo clippy"));',
    count: 1,
    reason: "what Clippy refuses is what the test checks",
  },
];
