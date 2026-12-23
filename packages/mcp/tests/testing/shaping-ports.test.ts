import { describe, expect, test } from "bun:test";
import { domainError, idOf } from "@livespec/contracts";
import type { BriefInput, QuestionInput } from "../../src/shaping-ports.ts";
import { createInMemoryShapingAgentPorts } from "./shaping-ports.ts";

const SH = idOf("shaping", "sh1");
const S1 = idOf("session", "s1");

const question = (recommended: [boolean, boolean]): QuestionInput => ({
  shapingId: SH,
  projectId: idOf("project", "p1"),
  asker: S1,
  ask: "Which limiter?",
  whyNow: "blocks the brief",
  options: [
    { id: "a", label: "Token bucket", consequence: "bursty", recommended: recommended[0] },
    { id: "b", label: "Fixed window", consequence: "simple", recommended: recommended[1] },
  ],
  evidence: [{ kind: "requirement", id: "r1", version: 1 }],
  onLater: "keep investigating",
});

const emptyBrief: BriefInput = { decisions: [], changes: [], amendments: [] };

describe("in-memory Shaping agent ports", () => {
  test("findingIssues flags a blank claim only", () => {
    const { writes } = createInMemoryShapingAgentPorts();
    const evidence = [{ kind: "link" as const, url: "https://x" }];
    expect(writes.findingIssues({ claim: "  ", status: "unclear", evidence })).toEqual([
      { path: "claim", message: "must not be blank" },
    ]);
    expect(writes.findingIssues({ claim: "ok", status: "unclear", evidence })).toEqual([]);
  });

  test("submitBrief refuses a brief without change, amendment or reason", async () => {
    const ports = createInMemoryShapingAgentPorts();
    const r = await ports.writes.submitBrief(SH, emptyBrief);
    expect(r).toMatchObject({
      ok: false,
      error: { code: "invalid-brief", details: { issues: [{ path: "noChangeReason" }] } },
    });
    expect(ports.calls.briefs).toEqual([]);
    const accepted = await ports.writes.submitBrief(SH, { ...emptyBrief, noChangeReason: "dup" });
    expect(accepted).toEqual({ ok: true, value: { round: 1, requestId: "rq-1" } });
  });

  test("ask refuses two recommended options", async () => {
    const ports = createInMemoryShapingAgentPorts();
    expect(await ports.questions.ask(question([true, true]))).toMatchObject({
      ok: false,
      error: { code: "incomplete-request", details: { missing: ["options"] } },
    });
    expect(ports.calls.questions).toEqual([]);
    expect(await ports.questions.ask(question([false, true]))).toMatchObject({ ok: true });
  });

  test("acknowledgeNext refuses a blank line", async () => {
    const ports = createInMemoryShapingAgentPorts();
    expect(await ports.acknowledgements.acknowledgeNext(S1, "   ")).toMatchObject({
      ok: false,
      error: { code: "invalid-input" },
    });
    expect(ports.calls.acks).toEqual([]);
  });

  test("refuseNext refuses the named port once", async () => {
    const ports = createInMemoryShapingAgentPorts();
    ports.refuseNext("progress", domainError("shaping-closed", "the shaping is closed"));
    expect(await ports.writes.recordProgress(SH, "x")).toMatchObject({
      ok: false,
      error: { code: "shaping-closed" },
    });
    expect(await ports.writes.recordProgress(SH, "x")).toEqual({ ok: true, value: undefined });
    expect(ports.calls.progress).toEqual(["x"]);
  });

  test("states read what was set", async () => {
    const ports = createInMemoryShapingAgentPorts();
    expect(await ports.states.read(SH)).toBeUndefined();
    ports.setState(SH, { stage: "active", inReview: false });
    expect(await ports.states.read(SH)).toEqual({ stage: "active", inReview: false });
  });
});
