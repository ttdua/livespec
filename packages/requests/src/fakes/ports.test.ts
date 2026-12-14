import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  FakeEvidenceResolver,
  FakeMainSessionOf,
  FakeReviewFindings,
  RecordingRequestInputs,
} from "./ports.ts";

const project = idOf("project", "p1");
const change = idOf("change", "c1");
const doc = { kind: "document", id: "d1", version: 2 } as const;

describe("FakeEvidenceResolver", () => {
  test("resolves in input order, defaults to current, logs calls", async () => {
    const f = new FakeEvidenceResolver();
    const other = { kind: "issue", id: "i1", version: 1 } as const;
    f.set(doc, "changed", 5);
    f.set(other, "missing");
    const out = await f.resolveMany(project, [
      other,
      doc,
      { kind: "request", id: "r", version: 3 },
    ]);
    expect(out.map((r) => r.status)).toEqual(["missing", "changed", "current"]);
    expect(out[1]?.currentVersion).toBe(5);
    expect(out[0]?.currentVersion).toBeUndefined();
    expect(out[2]?.currentVersion).toBe(3);
    expect(f.calls).toHaveLength(1);
  });
});

describe("FakeReviewFindings", () => {
  test("reports not run unless set", async () => {
    const f = new FakeReviewFindings();
    const q = { changeId: change, phaseId: "plan", iteration: 1, review: "plan" } as const;
    expect(await f.ofPhase(q)).toEqual({ ran: false, findings: [] });
    f.set(q, [{ id: "f1", title: "t", severity: "high", open: true }]);
    expect((await f.ofPhase(q)).findings).toHaveLength(1);
    expect(f.calls).toHaveLength(2);
  });
});

describe("RecordingRequestInputs", () => {
  test("same session and key keeps one input; failNext fails once", async () => {
    const i = new RecordingRequestInputs();
    const req = {
      projectId: project,
      sessionId: idOf("session", "s"),
      class: "answer",
      key: "k",
      text: "t",
    } as const;
    i.failNext();
    const first = await i.enqueue(req);
    expect(!first.ok && first.error.code).toBe("invalid-input");
    await i.enqueue(req);
    await i.enqueue(req);
    expect(i.inputs).toHaveLength(1);
  });
});

describe("FakeMainSessionOf", () => {
  test("returns the set session or undefined", async () => {
    const m = new FakeMainSessionOf();
    expect(await m.of(change)).toBeUndefined();
    m.set(change, idOf("session", "s"));
    expect(await m.of(change)).toBe(idOf("session", "s"));
  });
});
