import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { idOf, type SessionRole } from "@livespec/contracts";
import { answerPermission, nodePathResolver } from "../../src/acp/permissions.ts";
import type { PermissionAsk } from "../../src/acp/protocol.ts";
import { rig, until, type Rig } from "./test-support.ts";

const ALL_OPTIONS: { id: string; kind: "allow_always" | "allow_once" | "reject_once" }[] = [
  { id: "always", kind: "allow_always" },
  { id: "once", kind: "allow_once" },
  { id: "no", kind: "reject_once" },
];

let root = "";
let cwd = "";
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "livespec-perm-")));
  cwd = join(root, "work");
  await mkdir(join(cwd, "src"), { recursive: true });
  await writeFile(join(cwd, "src", "a.ts"), "");
  await symlink("/etc", join(cwd, "etc-link"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const ask = (over: Partial<PermissionAsk> = {}): PermissionAsk => ({
  title: "Edit a",
  toolKind: "edit",
  locations: [join(cwd, "src", "a.ts")],
  options: ALL_OPTIONS,
  ...over,
});

const decide = (a: PermissionAsk, role: SessionRole = "implementer", at = cwd) =>
  answerPermission({ role, cwd: at, paths: nodePathResolver }, a);

describe("permission answers", () => {
  test("Write inside the worktree", async () => {
    const { answer, update } = await decide(ask());
    expect(answer).toEqual({ outcome: "selected", optionId: "once" });
    expect(update).toEqual({
      kind: "permission",
      tool: "Edit a",
      toolKind: "edit",
      decision: "allowed",
      reason: "inside-worktree",
    });
  });

  test("Write outside the worktree", async () => {
    const direct = await decide(ask({ locations: ["/etc/hosts"] }));
    const linked = await decide(ask({ locations: [join(cwd, "etc-link", "hosts")] }));
    for (const { answer, update } of [direct, linked]) {
      expect(answer).toEqual({ outcome: "selected", optionId: "no" });
      expect(update).toMatchObject({ decision: "denied", reason: "outside-worktree" });
    }
  });

  test("dot-dot through the worktree is outside", async () => {
    const { update } = await decide(ask({ locations: [join(cwd, "..", "x")] }));
    expect(update).toMatchObject({ decision: "denied", reason: "outside-worktree" });
  });

  test("Read-only role cannot edit", async () => {
    const { answer, update } = await decide(ask(), "reviewer");
    expect(answer).toEqual({ outcome: "selected", optionId: "no" });
    expect(update).toMatchObject({ decision: "denied", reason: "role-read-only" });
  });

  test("New file inside the worktree", async () => {
    const { update } = await decide(ask({ locations: [join(cwd, "new", "dir", "b.ts")] }));
    expect(update).toMatchObject({ decision: "allowed", reason: "inside-worktree" });
  });

  test("A new file under a symlink to /etc is outside", async () => {
    const { update } = await decide(ask({ locations: [join(cwd, "etc-link", "new", "x")] }));
    expect(update).toMatchObject({ decision: "denied", reason: "outside-worktree" });
  });

  test("First failing reason wins", async () => {
    const { update } = await decide(ask({ locations: ["/etc/hosts"] }), "reviewer");
    expect(update).toMatchObject({ decision: "denied", reason: "outside-worktree" });
  });

  test("Request without a location", async () => {
    const { answer, update } = await decide(
      ask({ title: "Run tests", toolKind: "execute", locations: [] }),
    );
    expect(answer).toEqual({ outcome: "selected", optionId: "no" });
    expect(update).toEqual({
      kind: "permission",
      tool: "Run tests",
      toolKind: "execute",
      decision: "denied",
      reason: "no-location",
    });
  });

  test("a relative location is outside", async () => {
    const { update } = await decide(ask({ locations: ["src/a.ts"] }));
    expect(update).toMatchObject({ decision: "denied", reason: "outside-worktree" });
  });

  test("allow_always is never chosen: allowed without allow_once is cancelled", async () => {
    const { answer, update } = await decide(
      ask({ options: [{ id: "always", kind: "allow_always" }] }),
    );
    expect(answer).toEqual({ outcome: "cancelled" });
    expect(update).toMatchObject({ decision: "allowed" });
  });

  test("denied without reject_once is cancelled", async () => {
    const { answer } = await decide(
      ask({ locations: ["/etc/hosts"], options: [{ id: "always", kind: "allow_always" }] }),
    );
    expect(answer).toEqual({ outcome: "cancelled" });
  });

  test("symlinked cwd still allows files inside", async () => {
    const alias = join(root, "alias");
    await symlink(cwd, alias);
    const resolved = await nodePathResolver.realpathOfDeepestExisting(alias);
    const { update } = await decide(
      ask({ locations: [join(alias, "src", "a.ts"), join(cwd, "new.ts")] }),
      "implementer",
      resolved,
    );
    expect(update).toMatchObject({ decision: "allowed", reason: "inside-worktree" });
  });
});

describe("permission requests over the fake agent", () => {
  let r: Rig | undefined;
  afterEach(async () => {
    await r?.dispose();
    r = undefined;
  });

  test("answers reach the agent and subscribers get updates without arguments", async () => {
    const options = [
      { id: "always", kind: "allow_always" as const },
      { id: "once", kind: "allow_once" as const },
      { id: "no", kind: "reject_once" as const },
    ];
    r = await rig((dir) => ({
      turns: [
        {
          permissions: [
            { title: "Edit inside", kind: "edit", locations: [join(dir, "a.ts")], options },
            { title: "Edit hosts", kind: "edit", locations: ["/etc/hosts"], options },
          ],
        },
      ],
    }));
    // The session cwd goes through the OS temp dir as given (a symlink on macOS: /var).
    const viaTmp = join(tmpdir(), basename(r.dir));
    const created = await r.sessions.create(r.request("s1", { cwd: viaTmp }));
    expect(created.ok).toBe(true);
    const id = idOf("session", "s1");
    const updates = r.watch(id);
    await r.sessions.deliver(id, { inputId: idOf("input", "i1"), text: "go" });
    expect(await until(() => updates.some((u) => u.kind === "turn-ended"))).toBe(true);
    expect(updates.filter((u) => u.kind === "permission")).toEqual([
      {
        kind: "permission",
        tool: "Edit inside",
        toolKind: "edit",
        decision: "allowed",
        reason: "inside-worktree",
      },
      {
        kind: "permission",
        tool: "Edit hosts",
        toolKind: "edit",
        decision: "denied",
        reason: "outside-worktree",
      },
    ]);
    expect(JSON.stringify(updates)).not.toContain("arguments-must-not-leak");
    expect(r.received("permission-answer").map((a) => a.params)).toEqual([
      { outcome: "selected", optionId: "once" },
      { outcome: "selected", optionId: "no" },
    ]);
  });
});

describe("unresolvable paths are denied", () => {
  test("a dangling symlink to a path outside the worktree is outside", async () => {
    await symlink(join(root, "outside-new"), join(cwd, "dangle"));
    const { update } = await decide(ask({ locations: [join(cwd, "dangle", "x")] }));
    expect(update).toMatchObject({ decision: "denied", reason: "outside-worktree" });
  });

  test("a symlink loop inside the worktree is denied", async () => {
    await symlink(join(cwd, "loop-b"), join(cwd, "loop-a"));
    await symlink(join(cwd, "loop-a"), join(cwd, "loop-b"));
    const { answer, update } = await decide(ask({ locations: [join(cwd, "loop-a", "f")] }));
    expect(answer).toEqual({ outcome: "selected", optionId: "no" });
    expect(update).toMatchObject({ decision: "denied", reason: "outside-worktree" });
  });

  test("a dangling symlink to a path inside the worktree is inside", async () => {
    await symlink(join(cwd, "later"), join(cwd, "dangle-in"));
    const { update } = await decide(ask({ locations: [join(cwd, "dangle-in", "x")] }));
    expect(update).toMatchObject({ decision: "allowed", reason: "inside-worktree" });
  });
});

describe("physical resolution of relative links and dot segments", () => {
  test("exploit: a relative dangling link under an absolute link resolves outside", async () => {
    const outside = join(root, "outside", "deep", "dir");
    await mkdir(outside, { recursive: true });
    await symlink(outside, join(cwd, "a"));
    await symlink("../x", join(outside, "b"));
    const { update } = await decide(ask({ locations: [join(cwd, "a", "b", "f")] }));
    expect(update).toMatchObject({ decision: "denied", reason: "outside-worktree" });
  });

  test("a relative dangling link that stays inside the worktree is allowed", async () => {
    await mkdir(join(cwd, "sub"));
    await symlink("sub/new", join(cwd, "l"));
    const { update } = await decide(ask({ locations: [join(cwd, "l", "f")] }));
    expect(update).toMatchObject({ decision: "allowed", reason: "inside-worktree" });
  });

  test("a dot-dot after a missing component is denied, not collapsed", async () => {
    const { answer, update } = await decide(ask({ locations: [`${cwd}/missing/../x`] }));
    expect(answer).toEqual({ outcome: "selected", optionId: "no" });
    expect(update).toMatchObject({ decision: "denied", reason: "outside-worktree" });
  });
});

describe("opencode reviewer over the adapter", () => {
  const scripted = (dir: string, meta?: Record<string, unknown>) => ({
    permissions: [
      {
        title: "Edit a",
        kind: "edit" as const,
        locations: [join(dir, "src", "a.ts")],
        ...(meta === undefined ? {} : { meta }),
        options: ALL_OPTIONS,
      },
    ],
  });

  async function run(meta?: Record<string, unknown>) {
    const r = await rig((dir) => ({ defaultTurn: scripted(dir, meta) }), { command: "opencode" });
    const id = idOf("session", "s1");
    await r.sessions.create(r.request("s1", { role: "reviewer" }));
    const updates = r.watch(id);
    await r.sessions.deliver(id, { inputId: idOf("input", "i1"), text: "go" });
    expect(await until(() => updates.some((u) => u.kind === "turn-ended"))).toBe(true);
    const answers = r.received("permission-answer").map((a) => a.params);
    const denied = updates.filter((u) => u.kind === "permission");
    await r.dispose();
    return { answers, denied };
  }

  test("opencode reviewer edit is denied and recorded", async () => {
    const { answers, denied } = await run();
    expect(answers).toEqual([{ outcome: "selected", optionId: "no" }]);
    expect(denied).toMatchObject([{ decision: "denied", reason: "role-read-only" }]);
  });

  test("Agent's own subagent asks on the session", async () => {
    const { answers, denied } = await run({ "opencode/child-session": { id: "c1" } });
    expect(answers).toEqual([{ outcome: "selected", optionId: "no" }]);
    expect(denied).toMatchObject([{ decision: "denied", reason: "role-read-only" }]);
  });
});
