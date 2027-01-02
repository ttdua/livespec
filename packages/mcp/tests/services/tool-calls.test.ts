import { describe, expect, mock, test } from "bun:test";
import { domainError, err, idOf, ok } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import * as v from "valibot";
import type { SessionBinding } from "../../src/domain/binding.ts";
import { defineTool, type AnyTool } from "../../src/domain/tool.ts";
import { RecordingAuditLog } from "../testing/recording-audit-log.ts";
import { recordingLogger, recordingTracer } from "../testing/recording.ts";
import { createToolRegistry } from "../../src/services/registry.ts";
import type { ToolCallResult } from "../../src/services/execute.ts";
import { createToolCalls } from "../../src/services/tool-calls.ts";

function messageOf(r: ToolCallResult): string {
  if (!("message" in r)) throw new Error(`outcome ${r.outcome} has no message`);
  return r.message;
}

const binding = (role: SessionBinding["role"] = "main"): SessionBinding => ({
  sessionId: idOf("session", "s1"),
  projectId: idOf("project", "p1"),
  subject: { kind: "change", id: idOf("change", "c1") },
  role,
  taskId: "t1",
});

const TWO_ISSUES = [
  { source: "gate", code: "gate-not-approved", message: "not approved" },
  { source: "dependency", code: "dependency-not-merged", message: "not merged" },
];

function setup() {
  const checkSpy = mock(async () => ok(undefined));
  const lockedCheck = mock(async () => err({ message: "the plan is locked" }));
  const runSpy = mock(async () => ok("done"));
  const echoSpy = mock(() => undefined);
  const tools: AnyTool[] = [
    defineTool({
      name: "echo",
      description: "d",
      roles: ["main"],
      args: v.strictObject({ text: v.string() }),
      check: checkSpy,
      run: async (_c, a) => {
        echoSpy();
        return ok(a);
      },
    }),
    defineTool({
      name: "empty",
      description: "d",
      roles: ["main"],
      args: v.strictObject({}),
      run: async () => ok(null),
    }),
    defineTool({
      name: "locked",
      description: "d",
      roles: ["main"],
      args: v.strictObject({}),
      check: lockedCheck,
      run: runSpy,
    }),
    defineTool({
      name: "submit_finding",
      description: "d",
      roles: ["reviewer"],
      args: v.strictObject({}),
      check: checkSpy,
      run: runSpy,
    }),
    defineTool({
      name: "boom",
      description: "d",
      roles: ["main"],
      args: v.strictObject({}),
      run: async () => {
        throw new Error("boom");
      },
    }),
    defineTool({
      name: "gone",
      description: "d",
      roles: ["main"],
      args: v.strictObject({}),
      run: async () => err(domainError("not-found", "no such unit")),
    }),
    defineTool({
      name: "incomplete",
      description: "d",
      roles: ["main"],
      args: v.strictObject({}),
      run: async () =>
        err(domainError("phase-incomplete", "the phase is incomplete", { issues: TWO_ISSUES })),
    }),
    defineTool({
      name: "big",
      description: "d",
      roles: ["main"],
      args: v.strictObject({}),
      run: async () => ok({ n: 1n }),
    }),
  ];
  const registry = createToolRegistry();
  for (const t of tools) registry.register(t);
  const audit = new RecordingAuditLog();
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const clock = new ManualClock(new Date("2026-12-08T00:00:00Z"));
  registry.register(
    defineTool({
      name: "slow",
      description: "d",
      roles: ["main"],
      args: v.strictObject({}),
      run: async () => {
        clock.set(new Date(clock.now().getTime() + 250));
        return ok(null);
      },
    }),
  );
  const calls = createToolCalls({ registry, audit, logger, tracer, clock });
  return { calls, audit, logger, tracer, checkSpy, runSpy, echoSpy };
}

describe("createToolCalls", () => {
  test("another role's tool is unavailable, same as a missing one", async () => {
    const { calls, checkSpy, runSpy } = setup();
    const a = await calls.call(binding("scout"), "submit_finding", {});
    const b = await calls.call(binding("scout"), "nope", {});
    expect(a.outcome).toBe("unavailable");
    expect(checkSpy).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
    expect(a).toEqual({
      outcome: "unavailable",
      message: "tool submit_finding is not available in this session",
    });
    expect(messageOf(a).replace("submit_finding", "x")).toBe(messageOf(b).replace("nope", "x"));
  });

  test("Orchestrator calls in-process with a project subject", async () => {
    const seen: SessionBinding[] = [];
    const registry = createToolRegistry();
    registry.register(
      defineTool({
        name: "who",
        description: "d",
        roles: ["orchestrator"],
        args: v.strictObject({}),
        run: async (ctx) => {
          seen.push(ctx.binding);
          return ok(null);
        },
      }),
    );
    const calls = createToolCalls({
      registry,
      audit: new RecordingAuditLog(),
      logger: recordingLogger(),
      tracer: recordingTracer(),
      clock: new ManualClock(new Date(0)),
    });
    const b: SessionBinding = {
      ...binding("orchestrator"),
      subject: { kind: "project", id: idOf("project", "p1") },
    };
    expect(await calls.call(b, "who", {})).toEqual({ outcome: "ok", data: null });
    expect(seen).toEqual([b]);
  });

  test("Same name for another role", async () => {
    const registry = createToolRegistry();
    for (const role of ["shaping", "main"] as const) {
      registry.register(
        defineTool({
          name: "ask_question",
          description: "d",
          roles: [role],
          args: v.strictObject({}),
          run: async () => ok(role),
        }),
      );
    }
    const calls = createToolCalls({
      registry,
      audit: new RecordingAuditLog(),
      logger: recordingLogger(),
      tracer: recordingTracer(),
      clock: new ManualClock(new Date(0)),
    });
    for (const role of ["shaping", "main"] as const) {
      expect(await calls.call(binding(role), "ask_question", {})).toEqual({
        outcome: "ok",
        data: role,
      });
    }
    expect((await calls.call(binding("scout"), "ask_question", {})).outcome).toBe("unavailable");
  });

  test("missing arguments are an empty object", async () => {
    const { calls } = setup();
    expect((await calls.call(binding(), "empty", undefined)).outcome).toBe("ok");
  });

  test("invalid arguments are refused before the check", async () => {
    const { calls, checkSpy } = setup();
    const r = await calls.call(binding(), "echo", { text: 5 });
    expect(r.outcome).toBe("invalid");
    if (r.outcome === "invalid") expect(r.issues[0]?.path).toBe("text");
    expect(checkSpy).not.toHaveBeenCalled();
  });

  test("unknown key is invalid", async () => {
    const { calls, checkSpy, echoSpy } = setup();
    const r = await calls.call(binding(), "echo", { text: "a", projectId: "p2" });
    expect(r.outcome).toBe("invalid");
    if (r.outcome === "invalid") {
      expect(r.issues.some((i) => `${i.path} ${i.message}`.includes("projectId"))).toBe(true);
    }
    expect(checkSpy).not.toHaveBeenCalled();
    expect(echoSpy).not.toHaveBeenCalled();
  });

  test("state check refuses", async () => {
    const { calls, runSpy } = setup();
    expect(await calls.call(binding(), "locked", {})).toEqual({
      outcome: "refused",
      message: "the plan is locked",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  test("handler error result", async () => {
    const { calls } = setup();
    expect(await calls.call(binding(), "gone", {})).toEqual({
      outcome: "failed",
      code: "not-found",
      message: "no such unit",
    });
  });

  test("Details of a failure", async () => {
    const { calls } = setup();
    expect(await calls.call(binding(), "incomplete", {})).toEqual({
      outcome: "failed",
      code: "phase-incomplete",
      message: "the phase is incomplete",
      details: { issues: TWO_ISSUES },
    });
  });

  test("handler throws", async () => {
    const { calls, logger } = setup();
    expect(await calls.call(binding(), "boom", {})).toEqual({
      outcome: "error",
      message: "internal error",
    });
    const log = logger.logs.find((l) => l.level === "error");
    expect(log?.fields["tool"]).toBe("boom");
    expect(String(log?.fields["error"])).toContain("boom");
  });

  test("non-serialisable data is an error", async () => {
    const { calls } = setup();
    expect((await calls.call(binding(), "big", {})).outcome).toBe("error");
  });

  test("every call is audited without arguments", async () => {
    const { calls, audit } = setup();
    await calls.call(binding(), "echo", { text: "secret-arg" });
    await calls.call(binding(), "echo", { text: 5, extra: "secret-arg" });
    await calls.call(binding(), "locked", {});
    await calls.call(binding(), "nope", {});
    expect(audit.records.map((r) => r.outcome)).toEqual([
      "ok",
      "invalid",
      "refused",
      "unavailable",
    ]);
    expect(audit.records.map((r) => r.tool)).toEqual(["echo", "echo", "locked", "nope"]);
    for (const r of audit.records) {
      expect(r.sessionId).toBe(binding().sessionId);
      expect(r.projectId).toBe(binding().projectId);
      expect(r.role).toBe("main");
    }
    expect(JSON.stringify(audit.records)).not.toContain("secret-arg");
  });

  test("audit failure does not change the result", async () => {
    const { calls, audit, logger } = setup();
    audit.failNext(new Error("disk"));
    expect(await calls.call(binding(), "echo", { text: "a" })).toEqual({
      outcome: "ok",
      data: { text: "a" },
    });
    expect(logger.logs.some((l) => l.level === "error")).toBe(true);
  });

  test("duration is measured with the clock", async () => {
    const { calls, audit, logger } = setup();
    await calls.call(binding(), "slow", {});
    expect(audit.records[0]?.durationMs).toBe(250);
    expect(audit.records[0]?.calledAt).toEqual(new Date("2026-12-08T00:00:00Z"));
    expect(logger.logs.find((l) => l.level === "debug")?.fields["durationMs"]).toBe(250);
  });

  test("span and debug log per call", async () => {
    const { calls, tracer, logger } = setup();
    await calls.call(binding(), "echo", { text: "a" });
    expect(tracer.spans).toEqual([
      {
        name: "mcp.tool_call",
        attributes: {
          "mcp.tool": "echo",
          "mcp.role": "main",
          "project.id": "p1",
          "mcp.outcome": "ok",
        },
      },
    ]);
    const debug = logger.logs.filter((l) => l.level === "debug");
    expect(debug).toHaveLength(1);
    expect(debug[0]?.fields).toMatchObject({
      "mcp.tool": "echo",
      "mcp.role": "main",
      "project.id": "p1",
      "mcp.outcome": "ok",
    });
    expect(typeof debug[0]?.fields["durationMs"]).toBe("number");
  });

  test("a very long tool name is cut everywhere", async () => {
    const { calls, audit, tracer } = setup();
    const r = await calls.call(binding(), "x".repeat(10_000), {});
    expect(r.outcome).toBe("unavailable");
    expect(audit.records[0]?.tool).toHaveLength(100);
    expect(String(tracer.spans[0]?.attributes["mcp.tool"])).toHaveLength(100);
    expect(messageOf(r)).toContain("x".repeat(100));
    expect(messageOf(r)).not.toContain("x".repeat(101));
  });

  test("deeply nested arguments do not throw", async () => {
    const { calls } = setup();
    let deep: unknown = "end";
    for (let i = 0; i < 10_000; i++) deep = { a: deep };
    expect((await calls.call(binding(), "echo", deep)).outcome).toBe("invalid");
  });
});
