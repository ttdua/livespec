import { afterEach, describe, expect, test } from "bun:test";
import {
  compareCodePoints,
  domainError,
  err,
  idOf,
  isRecord,
  type BusEvent,
  type VerifyOutcome,
  type VerifyPort,
  type VerifyRequest,
} from "@livespec/contracts";
import type { ScriptedVerify } from "@livespec/contracts/fakes";
import type { KyselyPlugin } from "kysely";
import type { RepoWorkspace } from "../../src/workspace/repo-workspace.ts";
import {
  createHarness,
  CLONE,
  CHANGE_DIR,
  REF,
  UNIT_DIR,
  must,
  request,
  target,
  type Harness,
} from "./harness.ts";
import { createRunRepository } from "../../src/verify/run-repository.ts";
import { ChunkingVerify, GatedVerify, LeakyVerify } from "./test-support.ts";
import type { VerifyRun, VerifyRunnerDeps } from "../../src/verify/types.ts";

const open: Harness[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((h) => h.dispose()));
});
async function make(options: Parameters<typeof createHarness>[0] = {}): Promise<Harness> {
  const h = await createHarness(options);
  open.push(h);
  return h;
}

const red = (): VerifyOutcome => ({
  kind: "red",
  exitCode: 1,
  signal: null,
  durationMs: 1,
  outputTail: "",
});
const timeout = (): VerifyOutcome => ({
  kind: "cannot-run",
  reason: "timeout",
  durationMs: 1,
  outputTail: "",
});
const code = (r: { ok: boolean; error?: { code: string } }) =>
  r.ok ? "ok" : (r.error?.code ?? "none");
const payload = (e: BusEvent | undefined): Record<string, unknown> => {
  if (e === undefined || !isRecord(e.payload))
    throw new Error("expected an event with an object payload");
  return e.payload;
};
const tick = () => new Promise((r) => setTimeout(r, 0));

async function runToEnd(h: Harness, over: Parameters<typeof request>[0] = {}): Promise<VerifyRun> {
  const started = must(await h.runner.start(request(over)));
  return must(await h.runner.wait(started.id));
}

/** Abort-aware port: resolves as cancelled when its signal fires. */
const abortAware: VerifyPort = {
  run: (req: VerifyRequest) =>
    new Promise((resolve) => {
      req.signal?.addEventListener("abort", () =>
        resolve({ kind: "cannot-run", reason: "cancelled", durationMs: 0, outputTail: "" }),
      );
    }),
};

function passthrough(
  ws: RepoWorkspace,
  scripted: ScriptedVerify,
  over: Partial<VerifyRunnerDeps["workspace"]> = {},
) {
  return {
    resolveCommit: (ref, rev) => ws.resolveCommit(ref, rev),
    removeVerifyBase: (ref, o) => ws.removeVerifyBase(ref, o),
    async openVerifyBase(ref, o) {
      const opened = await ws.openVerifyBase(ref, o);
      if (opened.ok) scripted.addDirectory(opened.value.path);
      return opened;
    },
    ...over,
  } satisfies VerifyRunnerDeps["workspace"];
}

describe("start, validate, busy, list", () => {
  test("Start returns before the command ends", async () => {
    let gated!: GatedVerify;
    const h = await make({ port: (s) => (gated = new GatedVerify(s)) });
    h.scripted.define("bun test", { durationMs: 5000 });
    const run = must(await h.runner.start(request({ timeoutMs: 6000 })));
    expect(run.state).toBe("running");
    expect(run.outputTail).toBe("");
    expect(must(await h.runner.get(run.id)).state).toBe("running");
    gated.release();
    expect(must(await h.runner.wait(run.id)).state).toBe("finished");
  });

  test("Invalid requests are refused", async () => {
    let gitCalls = 0;
    const h = await make({
      wrap: (ws, s) =>
        passthrough(ws, s, {
          resolveCommit: async () => {
            gitCalls++;
            return err(domainError("failed", "x"));
          },
        }),
    });
    const bad = [
      request({ command: "" }),
      request({ timeoutMs: 0 }),
      request({ target: { kind: "unit", ref: { ...REF, change: "add-login", unit: "Form" } } }),
      request({ target: target.base("--output=x") }),
      request({ target: target.base("main:x") }),
    ];
    for (const req of bad) expect(code(await h.runner.start(req))).toBe("invalid-request");
    expect(await h.runner.list({ changeId: idOf("change", "c1") })).toEqual([]);
    expect(h.bus.published).toEqual([]);
    expect(gitCalls).toBe(0);
  });

  test("Red, green and cannot-run are distinguished", async () => {
    const h = await make();
    h.scripted.define("ok", { exitCode: 0, durationMs: 1 });
    h.scripted.define("bad", { exitCode: 3, durationMs: 1 });
    h.scripted.define("slow", { durationMs: 99_999 });
    const g = await runToEnd(h, { command: "ok" });
    const r = await runToEnd(h, { command: "bad" });
    const missing = await runToEnd(h, { command: "nothing" });
    const slow = await runToEnd(h, { command: "slow", timeoutMs: 10 });
    expect([g.outcome, g.exitCode]).toEqual(["green", 0]);
    expect([r.outcome, r.exitCode]).toEqual(["red", 3]);
    expect([missing.outcome, missing.reason]).toEqual(["cannot-run", "not-found"]);
    expect([slow.outcome, slow.reason]).toEqual(["cannot-run", "timeout"]);
    expect(g.state).toBe("finished");
    expect(g.finishedAt).toBeDefined();
  });

  test("Wait returns the stored run", async () => {
    const h = await make();
    h.scripted.define("bun test", { durationMs: 1, output: "hi" });
    const run = must(await h.runner.start(request()));
    const first = must(await h.runner.wait(run.id));
    const second = must(await h.runner.wait(run.id));
    expect(second).toEqual(first);
    expect(first.outputTail).toBe("hi");
    expect(code(await h.runner.wait(idOf("verify-run", "nope")))).toBe("not-found");
  });

  test("Unit run uses the unit worktree", async () => {
    const port = new ChunkingVerify([]);
    const h = await make({ port: () => port });
    const run = await runToEnd(h, { target: target.unit() });
    expect(port.calls[0]?.cwd).toBe(UNIT_DIR);
    expect(String(run.unitId)).toBe("form");
  });

  test("Second run in a busy directory is refused", async () => {
    let gated!: GatedVerify;
    const h = await make({ port: (s) => (gated = new GatedVerify(s)) });
    const first = must(await h.runner.start(request()));
    const second = await h.runner.start(request());
    expect(code(second)).toBe("busy");
    expect(!second.ok && second.error.details).toEqual({ runId: first.id });
    expect(await h.runner.list({ changeId: first.changeId })).toHaveLength(1);
    gated.release();
    await h.runner.wait(first.id);
  });

  test("Concurrent starts", async () => {
    let gated!: GatedVerify;
    const h = await make({ port: (s) => (gated = new GatedVerify(s)) });
    const results = await Promise.all([h.runner.start(request()), h.runner.start(request())]);
    expect(results.map(code).toSorted(compareCodePoints)).toEqual(["busy", "ok"]);
    expect(await h.runner.list({ changeId: idOf("change", "c1") })).toHaveLength(1);
    const survivor = results.find((r) => r.ok);
    gated.release();
    if (survivor?.ok) await h.runner.wait(survivor.value.id);
  });

  test("missing worktree cannot run", async () => {
    const h = await make({ withChangeDir: false });
    h.scripted.define("bun test", { durationMs: 1 });
    const run = await runToEnd(h);
    expect([run.outcome, run.reason]).toEqual(["cannot-run", "no-directory"]);
  });

  test("List covers every run of the change", async () => {
    let count = 0;
    const plugin: KyselyPlugin = {
      transformQuery: ({ node }) => {
        count++;
        return node;
      },
      transformResult: async ({ result }) => result,
    };
    let gated!: GatedVerify;
    const h = await make({ plugin, port: (s) => (gated = new GatedVerify(s)) });
    h.scripted.define("bun test", { durationMs: 1 });
    gated.release();
    const a = await runToEnd(h, { target: target.unit() });
    h.clock.advance(10);
    const b = await runToEnd(h, { target: target.base() });
    h.clock.advance(10);
    await runToEnd(h, {
      changeId: idOf("change", "c2"),
      target: { kind: "change", ref: { ...REF, change: "other" } },
    });
    h.clock.advance(10);
    const c = must(await h.runner.start(request({ command: "bun test" })));
    await h.runner.wait(c.id);
    count = 0;
    const list = await h.runner.list({ changeId: idOf("change", "c1") });
    expect(list.map((r) => r.id)).toEqual([a.id, b.id, c.id]);
    expect(count).toBe(1);
  });
});

describe("run, finish, events, wait, cancel", () => {
  test("Started then finished", async () => {
    const h = await make();
    h.scripted.define("bun test", { durationMs: 1 });
    const run = await runToEnd(h);
    const events = h.bus.published.filter((e) => e.type.startsWith("verify."));
    expect(events.map((e) => e.type)).toEqual([
      "verify.started",
      "verify.output",
      "verify.finished",
    ]);
    expect(h.types()[0]).toBe("verify.started");
    expect(h.types().at(-1)).toBe("verify.finished");
    const last = h.bus.published.at(-1);
    expect(payload(last)).toMatchObject({
      runId: run.id,
      changeId: run.changeId,
      outcome: "green",
    });
  });

  test("A run publishes started, output and finished in order", async () => {
    const port = new ChunkingVerify(["a", "b", "c"]);
    const h = await make({ port: () => port });
    const run = await runToEnd(h);
    const types = h.types();
    expect(types[0]).toBe("verify.started");
    expect(types.at(-1)).toBe("verify.finished");
    const outputs = h.bus.published.filter((e) => e.type === "verify.output");
    expect(outputs.length).toBeGreaterThanOrEqual(1);
    expect(outputs.length).toBeLessThanOrEqual(2);
    expect(payload(outputs.at(-1)).tail).toBe("abc");
    for (const e of h.bus.published) expect(payload(e).runId).toBe(run.id);
  });

  test("Pending output is flushed before finish", async () => {
    const port = new ChunkingVerify(["one", "two"]);
    const h = await make({ port: () => port });
    await runToEnd(h);
    const types = h.types();
    const finished = types.indexOf("verify.finished");
    expect(types.slice(finished + 1)).toEqual([]);
    const outputs = h.bus.published.filter((e) => e.type === "verify.output");
    expect(payload(outputs.at(-1)).tail).toBe("onetwo");
    h.fireTimers();
    await tick();
    expect(h.types()).toEqual(types);
  });

  test("an output event that cannot be built is logged and the run finishes", async () => {
    const port = new ChunkingVerify(["a"]);
    const h = await make({ port: () => port });
    const next = h.deps.ids.next.bind(h.deps.ids);
    let events = 0;
    h.deps.ids.next = (kind) => {
      // The first event id is for `verify.started`, the second for `verify.output`.
      if (kind === "event" && ++events === 2) throw new TypeError("no id");
      return next(kind);
    };
    const run = await runToEnd(h);
    expect(run.outcome).toBe("green");
    expect(h.types()).toEqual(["verify.started", "verify.finished"]);
    expect(h.logger.entries.filter((e) => e.level === "warn")).toEqual([
      {
        level: "warn",
        msg: "verify output event failed",
        fields: { runId: run.id, error: "TypeError" },
      },
    ]);
  });

  test("Cancelled run cannot run", async () => {
    const h = await make({ port: () => abortAware });
    const run = must(await h.runner.start(request()));
    expect(await h.runner.cancel(run.id)).toEqual({ ok: true, value: undefined });
    const done = must(await h.runner.wait(run.id));
    expect([done.outcome, done.reason]).toEqual(["cannot-run", "cancelled"]);
    expect(code(await h.runner.cancel(run.id))).toBe("not-running");
    expect(code(await h.runner.cancel(idOf("verify-run", "nope")))).toBe("not-found");
  });
});

describe("base, memo, cleanup", () => {
  const noBaseLeft = async (h: Harness) => {
    expect((await h.worktrees()).some((w) => w.path.includes(".verify-"))).toBe(false);
    expect((await h.git.resolveRef(CLONE, "livespec-verify/verify-run-1")).ok).toBe(false);
  };

  test("Red-on-base run does not touch the change worktree", async () => {
    const h = await make();
    await h.git.writeFile(CHANGE_DIR, "wip.txt", "wip");
    const snapshot = async () => ({
      head: must(await h.git.resolveRef(CHANGE_DIR, "HEAD")),
      status: must(await h.git.status(CHANGE_DIR)),
    });
    const before = await snapshot();
    h.scripted.define("bun test", { exitCode: 1, durationMs: 1 });
    const run = await runToEnd(h, { target: target.base() });
    expect(run.outcome).toBe("red");
    expect(await snapshot()).toEqual(before);
    await noBaseLeft(h);
  });

  test("Dependencies are linked, not moved", async () => {
    const h = await make();
    h.scripted.define("bun test", { durationMs: 1 });
    const run = await runToEnd(h, { target: target.base() });
    expect(h.linker.calls).toEqual([
      {
        from: CHANGE_DIR,
        to: `${CLONE}/.worktrees/.verify-${run.id}`,
        names: ["node_modules", ".venv", "vendor"],
      },
    ]);
  });

  test("Dependency folder that cannot be checked", async () => {
    let commands = 0;
    const h = await make({
      port: (scripted) => ({
        run: (req) => {
          commands++;
          return scripted.run(req);
        },
      }),
    });
    h.linker.link = async () => {
      throw Object.assign(new Error("denied"), { code: "EACCES" });
    };
    h.scripted.define("bun test", { durationMs: 1 });
    const run = await runToEnd(h, { target: target.base() });
    expect([run.outcome, run.reason]).toEqual(["cannot-run", "spawn-error"]);
    expect(commands).toBe(0);
    expect(h.logger.entries).toContainEqual({
      level: "warn",
      msg: "verify dependencies not linked",
      fields: { runId: run.id, code: "EACCES" },
    });
  });

  test("Unresolvable base cannot run", async () => {
    const h = await make();
    const run = must(await h.runner.start(request({ target: target.base("no-such-branch") })));
    expect([run.state, run.outcome, run.reason]).toEqual(["finished", "cannot-run", "spawn-error"]);
    expect(h.types()).toEqual(["verify.started", "verify.finished"]);
    await noBaseLeft(h);
  });

  test("Cancel during base setup", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const port = new ChunkingVerify([]);
    const h = await make({
      port: () => port,
      wrap: (ws, s) =>
        passthrough(ws, s, {
          async openVerifyBase(ref, o) {
            await gate;
            const opened = await ws.openVerifyBase(ref, o);
            if (opened.ok) s.addDirectory(opened.value.path);
            return opened;
          },
        }),
    });
    const run = must(await h.runner.start(request({ target: target.base() })));
    must(await h.runner.cancel(run.id));
    release();
    const done = must(await h.runner.wait(run.id));
    expect([done.outcome, done.reason]).toEqual(["cannot-run", "cancelled"]);
    expect(port.calls).toHaveLength(0);
    await noBaseLeft(h);
  });

  test("Same base and command are run once", async () => {
    const port = new ChunkingVerify([], red());
    const h = await make({ port: () => port });
    const first = await runToEnd(h, { target: target.base(), sessionId: idOf("session", "s-1") });
    const eventsBefore = h.bus.published.length;
    const second = must(
      await h.runner.start(request({ target: target.base(), sessionId: idOf("session", "s-1") })),
    );
    expect(second.id).toBe(first.id);
    expect(port.calls).toHaveLength(1);
    expect(h.bus.published).toHaveLength(eventsBefore);
    expect(h.signals.inputs).toHaveLength(1);
  });

  test("Cannot-run is retried", async () => {
    const port = new ChunkingVerify([], timeout());
    const h = await make({ port: () => port });
    const first = await runToEnd(h, { target: target.base() });
    const second = await runToEnd(h, { target: target.base() });
    expect(second.id).not.toBe(first.id);
    expect(port.calls).toHaveLength(2);
  });

  test("New base commit is run again", async () => {
    const port = new ChunkingVerify([], red());
    const h = await make({ port: () => port });
    await runToEnd(h, { target: target.base() });
    await h.git.writeFile(CLONE, "new.txt", "n");
    must(await h.git.commitAll(CLONE, { message: "more" }));
    await runToEnd(h, { target: target.base() });
    expect(port.calls).toHaveLength(2);
  });

  test("In-flight base run is not started twice", async () => {
    let gated!: GatedVerify;
    const h = await make({ port: (s) => (gated = new GatedVerify(s)) });
    h.scripted.define("bun test", { durationMs: 1 });
    const first = must(await h.runner.start(request({ target: target.base() })));
    const second = await h.runner.start(request({ target: target.base() }));
    expect(code(second)).toBe("busy");
    expect(!second.ok && second.error.details).toEqual({ runId: first.id });
    gated.release();
    await h.runner.wait(first.id);
    expect(gated.runs).toBe(1);
  });

  test("concurrent base start", async () => {
    let gated!: GatedVerify;
    const h = await make({ port: (s) => (gated = new GatedVerify(s)) });
    const results = await Promise.all([
      h.runner.start(request({ target: target.base() })),
      h.runner.start(request({ target: target.base() })),
    ]);
    expect(results.map(code).toSorted(compareCodePoints)).toEqual(["busy", "ok"]);
    expect(await h.runner.list({ changeId: idOf("change", "c1") })).toHaveLength(1);
    gated.release();
    await tick();
  });

  test("cleanup failure keeps the run", async () => {
    const h = await make({
      wrap: (ws, s) =>
        passthrough(ws, s, { removeVerifyBase: async () => err(domainError("failed", "locked")) }),
    });
    h.scripted.define("bun test", { durationMs: 1 });
    const run = await runToEnd(h, { target: target.base() });
    expect(run.state).toBe("finished");
    const errors = h.logger.entries.filter((e) => e.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.fields.runId).toBe(run.id);
  });
});

describe("signal Input", () => {
  const session = idOf("session", "s-1");

  test("Finished run reaches its session", async () => {
    const h = await make();
    h.scripted.define("bun test", { exitCode: 3, durationMs: 7, output: "boom" });
    const run = await runToEnd(h, { sessionId: session });
    expect(h.signals.inputs).toHaveLength(1);
    const input = h.signals.inputs[0];
    expect(input).toMatchObject({
      class: "signal",
      sessionId: session,
      idempotencyKey: `verify:${run.id}`,
    });
    expect(input?.text.split("\n")[0]).toBe(`Verify ${run.id} red (exit 3) in 7 ms`);
    expect(input?.text).toContain("boom");
  });

  test("a run without a session enqueues nothing", async () => {
    const h = await make();
    h.scripted.define("bun test", { durationMs: 1 });
    await runToEnd(h);
    expect(h.signals.inputs).toEqual([]);
  });

  for (const mode of ["invalid", "throw"] as const) {
    test(`Failed enqueue keeps the run (${mode})`, async () => {
      const h = await make();
      h.signals.mode = mode;
      h.scripted.define("bun test", { exitCode: 1, durationMs: 1 });
      const run = await runToEnd(h, { sessionId: session });
      expect(run.state).toBe("finished");
      const errors = h.logger.entries.filter((e) => e.level === "error");
      expect(errors).toHaveLength(1);
      expect(errors[0]?.fields.runId).toBe(run.id);
    });
  }

  test("Known tokens never stored", async () => {
    const command = "X=ghp_known sh -c 'echo $X extra-1'";
    const h = await make();
    h.scripted.define(command, { durationMs: 1, output: "ghp_known extra-1 end" });
    const run = await runToEnd(h, { command, sessionId: session, secrets: ["extra-1"] });
    const stored = must(await h.runner.get(run.id));
    expect(stored.command).toContain("[redacted]");
    const everything = JSON.stringify([
      stored,
      h.bus.published,
      h.signals.inputs,
      h.logger.entries,
      h.tracer.spans,
    ]);
    expect(everything).not.toContain("ghp_known");
    expect(everything).not.toContain("extra-1");
  });
});

async function storedFinished(h: Harness, id: VerifyRun["id"]): Promise<VerifyRun> {
  for (let i = 0; i < 200; i++) {
    const run = must(await h.runner.get(id));
    if (run.state === "finished") return run;
    await tick();
  }
  throw new Error("run never finished");
}

describe("fix round 1", () => {
  const session = idOf("session", "s-1");

  test("Known tokens are redacted by the runner itself", async () => {
    const raw = "out ghp_known extra-1 end";
    const h = await make({ port: () => new LeakyVerify(raw) });
    const run = await runToEnd(h, {
      command: "X=ghp_known run extra-1",
      sessionId: session,
      secrets: ["extra-1"],
    });
    expect(run.outputTail).toBe("out [redacted] [redacted] end");
    const everything = JSON.stringify([
      must(await h.runner.get(run.id)),
      h.bus.published,
      h.signals.inputs,
      h.logger.entries,
      h.tracer.spans,
    ]);
    expect(everything).not.toContain("ghp_known");
    expect(everything).not.toContain("extra-1");
  });

  test("Same base and command are run once when the command holds a secret", async () => {
    const port = new ChunkingVerify([], red());
    const h = await make({ port: () => port });
    const req = request({
      target: target.base(),
      command: "T=ghp_known bun test",
      secrets: ["extra-1"],
    });
    const first = must(await h.runner.start(req));
    await h.runner.wait(first.id);
    const second = must(await h.runner.start(req));
    expect(second.id).toBe(first.id);
    expect(port.calls).toHaveLength(1);
  });

  test("memo key varies with command, unit and change", async () => {
    const port = new ChunkingVerify([], red());
    const h = await make({ port: () => port });
    const base = { target: target.base() };
    await runToEnd(h, base);
    await runToEnd(h, { ...base, command: "other" });
    await runToEnd(h, { target: target.base("main", "form") });
    await runToEnd(h, { ...base, changeId: idOf("change", "c2") });
    expect(port.calls).toHaveLength(4);
  });

  test("a finished run no longer blocks a new start while notify is pending", async () => {
    const h = await make();
    let release!: () => void;
    h.signals.gate = new Promise<void>((r) => (release = r));
    h.scripted.define("bun test", { durationMs: 1 });
    const first = must(await h.runner.start(request({ sessionId: session })));
    expect((await storedFinished(h, first.id)).state).toBe("finished");
    const second = await h.runner.start(request());
    expect(code(second)).toBe("ok");
    release();
    await h.runner.wait(must(second).id);
  });

  test("a finished base run is found as memo, not busy, while cleanup is pending", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const port = new ChunkingVerify([], red());
    const h = await make({
      port: () => port,
      wrap: (ws, s) =>
        passthrough(ws, s, {
          removeVerifyBase: async (ref, o) => {
            await gate;
            return ws.removeVerifyBase(ref, o);
          },
        }),
    });
    const first = must(await h.runner.start(request({ target: target.base() })));
    await storedFinished(h, first.id);
    const second = must(await h.runner.start(request({ target: target.base() })));
    expect(second.id).toBe(first.id);
    release();
    await h.runner.wait(first.id);
  });

  test("recover continues after a failing row", async () => {
    let updates = 0;
    const plugin: KyselyPlugin = {
      transformQuery: ({ node }) => {
        if (node.kind === "UpdateQueryNode" && ++updates === 2) throw new Error("db down");
        return node;
      },
      transformResult: async ({ result }) => result,
    };
    const h = await make({
      plugin,
      wrap: (ws, s) =>
        passthrough(ws, s, { removeVerifyBase: async () => err(domainError("failed", "locked")) }),
    });
    const repo = createRunRepository(h.db);
    const sha = must(await h.ws.resolveCommit(REF, "main"));
    const common = {
      projectId: idOf("project", "p1"),
      changeId: idOf("change", "c1"),
      command: "bun test",
      timeoutMs: 1000,
      state: "running" as const,
      outputTail: "",
    };
    await repo.insert({
      ...common,
      id: idOf("verify-run", "a"),
      targetKind: "base",
      target: target.base(),
      baseSha: sha,
      startedAt: new Date(1),
    });
    await repo.insert({
      ...common,
      id: idOf("verify-run", "b"),
      targetKind: "change",
      target: target.change(),
      startedAt: new Date(2),
    });
    await repo.insert({
      ...common,
      id: idOf("verify-run", "c"),
      targetKind: "change",
      target: target.change(),
      startedAt: new Date(3),
    });
    expect(await h.runner.recover()).toBe(2);
    const states = await Promise.all(
      ["a", "b", "c"].map(async (id) => must(await h.runner.get(idOf("verify-run", id))).state),
    );
    expect(states).toEqual(["finished", "running", "finished"]);
    const errors = h.logger.entries.filter((e) => e.level === "error").map((e) => e.fields.runId);
    expect(errors).toContain("a");
    expect(errors).toContain("b");
  });
});

describe("recover and observability", () => {
  test("Running rows are closed at start", async () => {
    const h = await make();
    const repo = createRunRepository(h.db);
    const sha = must(await h.ws.resolveCommit(REF, "main"));
    must(await h.ws.openVerifyBase(REF, { id: "old-2", sha }));
    const common = {
      projectId: idOf("project", "p1"),
      changeId: idOf("change", "c1"),
      sessionId: idOf("session", "s-1"),
      command: "bun test",
      timeoutMs: 1000,
      state: "running" as const,
      outputTail: "",
      startedAt: new Date(1),
    };
    await repo.insert({
      ...common,
      id: idOf("verify-run", "old-1"),
      targetKind: "change",
      target: target.change(),
    });
    await repo.insert({
      ...common,
      id: idOf("verify-run", "old-2"),
      targetKind: "base",
      target: target.base(),
      baseSha: sha,
    });
    expect(await h.runner.recover()).toBe(2);
    for (const id of ["old-1", "old-2"]) {
      const run = must(await h.runner.get(idOf("verify-run", id)));
      expect([run.state, run.outcome, run.reason, run.durationMs, run.outputTail]).toEqual([
        "finished",
        "cannot-run",
        "cancelled",
        0,
        "",
      ]);
    }
    expect(h.types().filter((t) => t === "verify.finished")).toHaveLength(2);
    expect((await h.worktrees()).some((w) => w.path.includes(".verify-old-2"))).toBe(false);
    expect(h.signals.inputs).toEqual([]);
    expect(await h.runner.recover()).toBe(0);
  });

  test("Cannot-run is logged as a warning", async () => {
    const h = await make();
    const run = await runToEnd(h, { command: "missing" });
    const warns = h.logger.entries.filter((e) => e.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.fields).toMatchObject({ runId: run.id, reason: "not-found" });
    expect(h.tracer.spans).toContainEqual({
      name: "verify.run",
      attributes: { outcome: "cannot-run" },
    });
    expect(h.tracer.spans.some((s) => s.name === "verify.start")).toBe(true);
  });
});

describe("shutdown", () => {
  test("Stop cancels in-flight runs", async () => {
    const h = await make({ port: () => abortAware });
    const run = must(await h.runner.start(request()));
    await h.runner.stop();
    const stored = must(await h.runner.get(run.id));
    expect([stored.state, stored.outcome, stored.reason]).toEqual([
      "finished",
      "cannot-run",
      "cancelled",
    ]);
    expect(code(await h.runner.start(request()))).toBe("stopped");
  });

  test("Stop during a pending start leaves no run behind", async () => {
    let released!: () => void;
    const gate = new Promise<void>((r) => (released = r));
    let portCalls = 0;
    const counting: VerifyPort = {
      run: (req) => {
        portCalls++;
        return abortAware.run(req);
      },
    };
    const h = await make({
      port: () => counting,
      wrap: (ws, s) =>
        passthrough(ws, s, {
          resolveCommit: async (ref, rev) => {
            await gate;
            return ws.resolveCommit(ref, rev);
          },
        }),
    });
    const starting = h.runner.start(request({ target: target.base() }));
    await tick();
    let stopped = false;
    const stopping = h.runner.stop().then(() => (stopped = true));
    await tick();
    expect(stopped).toBe(false);
    released();
    const started = await starting;
    await stopping;
    expect(started.ok).toBe(true);
    const stored = must(started);
    const row = must(await h.runner.get(stored.id));
    expect([row.state, row.outcome, row.reason]).toEqual(["finished", "cannot-run", "cancelled"]);
    expect(portCalls).toBe(0);
    expect((await h.worktrees()).filter((w) => w.path.includes(".verify-"))).toEqual([]);
    expect(h.types()).toEqual(["verify.started", "verify.finished"]);
    expect(code(await h.runner.start(request()))).toBe("stopped");
  });

  test("Stop is bounded when a pending start hangs", async () => {
    let released!: () => void;
    const gate = new Promise<void>((r) => (released = r));
    const h = await make({
      stopTimeoutMs: 50,
      wrap: (ws, s) =>
        passthrough(ws, s, {
          resolveCommit: async (ref, rev) => {
            await gate;
            return ws.resolveCommit(ref, rev);
          },
        }),
    });
    const starting = h.runner.start(request({ target: target.base() }));
    await tick();
    const began = performance.now();
    await h.runner.stop();
    expect(performance.now() - began).toBeLessThan(1000);
    expect(code(await h.runner.start(request()))).toBe("stopped");
    released();
    await starting;
  });

  test("Stop gives up after its timeout on a run that ignores the signal", async () => {
    const hung: VerifyPort = { run: () => new Promise(() => {}) };
    const h = await make({ port: () => hung, stopTimeoutMs: 20 });
    must(await h.runner.start(request()));
    const started = performance.now();
    await h.runner.stop();
    expect(performance.now() - started).toBeLessThan(1000);
  });

  test("A rejected run still releases its in-flight slot", async () => {
    // Inside the traced run the secrets lookup fails, so the run itself rejects.
    let tracing = false;
    const h = await make({
      port: () => abortAware,
      knownSecrets: () => {
        if (tracing) throw new Error("secrets unavailable");
        return [];
      },
    });
    const real = h.deps.tracer.span.bind(h.deps.tracer);
    h.deps.tracer.span = (name, fn, attrs) =>
      real(
        name,
        (span) => {
          tracing = name === "verify.run";
          try {
            return fn(span);
          } finally {
            tracing = false;
          }
        },
        attrs,
      );
    const first = must(await h.runner.start(request()));
    await tick();
    expect(h.logger.entries.some((e) => e.level === "error")).toBe(true);
    expect(code(await h.runner.cancel(first.id))).toBe("not-running");
    const again = await h.runner.start(request());
    expect(code(again)).toBe("ok");
  });
});
