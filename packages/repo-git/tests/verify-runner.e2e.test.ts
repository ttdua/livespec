import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { compareCodePoints, idOf } from "@livespec/contracts";
import { systemClock } from "@livespec/contracts/system";
import {
  InMemoryEventBus,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { createTestStore } from "@livespec/store/testing";
import {
  BunVerify,
  createVerifyRunner,
  fsDependencyLinker,
  GitCli,
  RepoWorkspace,
  verifyMigrations,
  type SignalInput,
  type VerifyRun,
  type VerifyRunRequest,
  type VerifyTarget,
} from "../src/index.ts";
import type { VerifyDb } from "../src/verify/types.ts";
import { cleanupTemp, gitSync, isolatedGitEnv, makeTemp, seedBareRemote } from "./support/temp.ts";

afterAll(cleanupTemp);

const stores: { dispose(): Promise<void> }[] = [];
afterEach(async () => {
  for (const store of stores.splice(0)) await store.dispose();
});

const SECRET = "ghp_known";

async function subject() {
  const root = makeTemp();
  const home = join(root, "home");
  mkdirSync(home);
  const env = isolatedGitEnv(home);
  const remote = seedBareRemote(root, env);
  const ws = new RepoWorkspace({
    git: new GitCli({ logger: noopLogger, env }),
    logger: noopLogger,
    tracer: noopTracer,
    schemes: ["file:"],
  });
  const ref = { root: join(root, "projects"), owner: "acme", repo: "app" };
  const clone = await ws.openProject(ref, { url: `file://${remote}` });
  if (!clone.ok) throw new Error(clone.error.message);
  const changeRef = { ...ref, change: "add-login" };
  const change = await ws.openChange(changeRef, { from: "main" });
  if (!change.ok) throw new Error(change.error.message);

  const store = await createTestStore<VerifyDb>({ modules: [verifyMigrations] });
  stores.push(store);
  const bus = new InMemoryEventBus();
  const signals: SignalInput[] = [];
  const runner = createVerifyRunner({
    db: store.db,
    workspace: ws,
    verify: new BunVerify({ logger: noopLogger, killGraceMs: 100 }),
    linker: fsDependencyLinker,
    bus,
    clock: systemClock,
    ids: new SequentialIdGenerator(),
    signals: {
      async enqueue(raw) {
        signals.push(raw);
        return { ok: true, value: undefined };
      },
    },
    knownSecrets: () => [SECRET],
    logger: noopLogger,
    tracer: noopTracer,
  });

  const run = async (
    command: string,
    over: Partial<VerifyRunRequest> = {},
    target: VerifyTarget = { kind: "change", ref: changeRef },
  ): Promise<VerifyRun> => {
    const req: VerifyRunRequest = {
      projectId: idOf("project", "p1"),
      changeId: idOf("change", "c1"),
      sessionId: idOf("session", "s1"),
      target,
      command,
      timeoutMs: 5000,
      ...over,
    };
    const started = await runner.start(req);
    if (!started.ok) throw new Error(started.error.message);
    const done = await runner.wait(started.value.id);
    if (!done.ok) throw new Error(done.error.message);
    return done.value;
  };
  return {
    env,
    clone: clone.value.path,
    change: change.value.path,
    changeRef,
    run,
    store,
    bus,
    signals,
  };
}

describe("verify runner on real git and shell", () => {
  test("red, green and cannot-run on real commands", async () => {
    const s = await subject();
    const green = await s.run("true");
    const red = await s.run("exit 3");
    const missing = await s.run("livespec-no-such-cmd");
    const slow = await s.run("sleep 2", { timeoutMs: 200 });
    const rows = await s.store.db.selectFrom("verify_runs").selectAll().execute();
    expect(rows).toHaveLength(4);
    const pick = (r: VerifyRun) => rows.find((row) => row.id === r.id);
    expect([green, red, missing, slow].map((r) => [r.outcome, r.exitCode, r.reason])).toEqual([
      ["green", 0, undefined],
      ["red", 3, undefined],
      ["cannot-run", undefined, "not-found"],
      ["cannot-run", undefined, "timeout"],
    ]);
    expect(pick(green)?.outcome).toBe("green");
    expect(pick(green)?.exit_code).toBe(0);
    expect(pick(red)?.outcome).toBe("red");
    expect(pick(red)?.exit_code).toBe(3);
    expect(pick(missing)?.reason).toBe("not-found");
    expect(pick(slow)?.reason).toBe("timeout");
  });

  test("known token never stored", async () => {
    const s = await subject();
    const result = await s.run(`X=${SECRET} sh -c 'echo $X'`);
    expect(result.outcome).toBe("green");
    const rows = JSON.stringify(await s.store.db.selectFrom("verify_runs").selectAll().execute());
    const signalText = s.signals.map((x) => x.text).join("\n");
    expect(rows).not.toContain(SECRET);
    expect(JSON.stringify(s.bus.published)).not.toContain(SECRET);
    expect(signalText).not.toContain(SECRET);
    expect(rows).toContain("[redacted]");
    expect(signalText).toContain("[redacted]");
  });

  test("request secret never stored", async () => {
    const s = await subject();
    await s.run("echo extra-1", { secrets: ["extra-1"] });
    const rows = JSON.stringify(await s.store.db.selectFrom("verify_runs").selectAll().execute());
    expect(rows).not.toContain("extra-1");
    expect(rows).toContain("[redacted]");
    expect(s.signals.map((x) => x.text).join("\n")).not.toContain("extra-1");
  });

  test("red-on-base leaves the change worktree untouched", async () => {
    const s = await subject();
    gitSync(s.change, s.env, "commit", "--allow-empty", "-m", "ahead");
    await Bun.write(join(s.change, "wip.txt"), "uncommitted");
    await Bun.write(join(s.change, "node_modules/pkg/index.js"), "x");
    const snapshot = () => ({
      status: gitSync(s.change, s.env, "status", "--porcelain"),
      head: gitSync(s.change, s.env, "rev-parse", "HEAD"),
      branch: gitSync(s.change, s.env, "branch", "--show-current"),
      files: [...new Bun.Glob("**/*").scanSync({ cwd: s.change, dot: true })].toSorted(
        compareCodePoints,
      ),
    });
    const before = snapshot();

    const result = await s.run(
      "test -f node_modules/pkg/index.js || exit 2; touch made; exit 1",
      {},
      { kind: "base", ref: s.changeRef, base: "main" },
    );

    // exit 1 (not 2) proves node_modules was linked into the verify worktree.
    expect(result.outcome).toBe("red");
    expect(result.exitCode).toBe(1);
    expect(snapshot()).toEqual(before);
    expect(existsSync(join(s.change, "node_modules/pkg/index.js"))).toBe(true);
    expect(existsSync(join(s.clone, ".worktrees"))).toBe(true);
    const leftovers = [
      ...new Bun.Glob(".worktrees/.verify-*").scanSync({
        cwd: s.clone,
        dot: true,
        onlyFiles: false,
      }),
    ];
    expect(leftovers).toEqual([]);
    expect(gitSync(s.clone, s.env, "branch", "--list", "livespec-verify/*")).toBe("");
  });
});
