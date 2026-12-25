import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type RequestId } from "@livespec/contracts";
import { contentVersion } from "../../src/domain/content-version.ts";
import {
  C1,
  C2,
  P1,
  S1,
  U3,
  answerStored,
  codeOf,
  countingRepos,
  doc,
  gate,
  must,
  present,
  question,
  setupRequests,
  withdrawStored,
  type Harness,
} from "./test-support.ts";

let h: Harness;
afterEach(() => h.dispose());

const requirement = { kind: "requirement", id: "R1", version: 1 } as const;
const unit = { kind: "unit", id: "U3", version: 2 } as const;
const issue = { kind: "issue", id: "I1", version: 1 } as const;

describe("get", () => {
  test("one resolver call over the distinct references, claims with support", async () => {
    h = await setupRequests();
    const raw = question(
      {},
      {
        evidence: [requirement, unit, doc()],
        briefing: [
          { text: "Nginx sets X-Real-IP", evidence: [doc()] },
          { text: "Spoofable", evidence: [issue] },
          { text: "No evidence" },
        ],
      },
    );
    const r = must(await h.service.open(raw));
    must(await h.service.reply(r.id, S1, "hello"));
    const before = h.evidence.calls.length;
    const view = must(await h.service.get(r.id));
    expect(h.evidence.calls.slice(before).map((c) => c.refs)).toEqual([
      [requirement, unit, doc(), issue],
    ]);
    expect(view.evidence.map((e) => e.reference)).toEqual([requirement, unit, doc()]);
    expect(view.claims.map((c) => c.support)).toEqual(["supported", "supported", "unsupported"]);
    expect(view.contentVersion).toBe(contentVersion(1, view.evidence));
    expect(view.rounds).toHaveLength(1);
    expect(view.thread.map((m) => m.text)).toEqual(["hello"]);
    expect(view.findings).toBeUndefined();
    expect(h.findings.calls).toEqual([]);
    expect(h.tracer.spans.at(-1)).toMatchObject({
      name: "requests.get",
      attributes: { "request.id": r.id, "project.id": P1 },
    });
  });

  test("Answering does not load", async () => {
    h = await setupRequests();
    const r = must(await h.service.open(question({}, { evidence: [issue] })));
    h.evidence.loads.length = 0;
    h.evidence.calls.length = 0;
    must(await h.service.get(r.id));
    expect(h.evidence.calls.flatMap((call) => call.refs)).toContainEqual(issue);
    expect(h.evidence.loads).toEqual([]);
  });

  test("a gate lists every finding with its disposition, one findings call", async () => {
    h = await setupRequests();
    const r = must(await h.service.open(gate("plan-gate")));
    const findings = [
      { id: "f1", title: "a", severity: "minor", disposition: "fixed", open: false },
      { id: "f2", title: "b", severity: "major", disposition: "rejected", open: false },
    ];
    h.findings.set({ changeId: C1, phaseId: "plan", iteration: 1, review: "plan" }, findings);
    const before = h.findings.calls.length;
    const view = must(await h.service.get(r.id));
    expect(view.findings).toEqual(findings);
    expect(h.findings.calls.length - before).toBe(1);
  });

  test("an unknown id is request-not-found", async () => {
    h = await setupRequests();
    const res = await h.service.get(idOf("request", "nope"));
    expect(codeOf(res)).toBe("request-not-found");
    expect(h.tracer.spans.at(-1)?.attributes["error.code"]).toBe("request-not-found");
  });
});

describe("lists", () => {
  test("listWaiting returns the open requests oldest first in one read", async () => {
    const counting = countingRepos();
    h = await setupRequests({ repos: counting.repos });
    const ids: RequestId[] = [];
    for (const ask of ["first", "second", "third", "fourth"]) {
      ids.push(must(await h.service.open(question({}, { ask }))).id);
      h.clock.advance(1000);
    }
    await answerStored(h, ids[1] ?? idOf("request", "?"), "a");
    const reads = counting.requestReads();
    const rows = await h.service.listWaiting(P1);
    expect(counting.requestReads() - reads).toBe(1);
    expect(rows.map((r) => r.ask)).toEqual(["first", "third", "fourth"]);
    expect(rows[0]).toEqual({
      id: present(ids[0], "first id"),
      kind: "question",
      subject: { kind: "change", changeId: C1 },
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      ask: "first",
      whyNow: "Blocks the build",
      blocking: true,
      state: "open",
      awaitingRevision: false,
      round: 1,
      openedAt: new Date("2026-12-21T10:00:00Z"),
    });
  });

  test("listByItem lists a change with its units, or a unit alone, in one read each", async () => {
    const counting = countingRepos();
    h = await setupRequests({ repos: counting.repos });
    const g = must(await h.service.open(gate("define-gate")));
    await answerStored(h, g.id, "approve");
    h.clock.advance(1000);
    const w = must(await h.service.open(question({}, { ask: "withdrawn" })));
    await withdrawStored(h, w.id);
    h.clock.advance(1000);
    const subject = { kind: "change", changeId: C1, unitId: U3 };
    const origin = { phaseId: "build", phaseKind: "build", iteration: 1, unitId: U3 };
    const u = must(await h.service.open(question({ subject, origin }, { ask: "unit" })));
    must(await h.service.open(question({ subject: { kind: "change", changeId: C2 } })));
    let reads = counting.requestReads();
    const byChange = await h.service.listByItem(P1, { kind: "change", changeId: C1 });
    expect(counting.requestReads() - reads).toBe(1);
    expect(byChange.map((r) => [r.id, r.state])).toEqual([
      [g.id, "answered"],
      [w.id, "withdrawn"],
      [u.id, "open"],
    ]);
    reads = counting.requestReads();
    const byUnit = await h.service.listByItem(P1, { kind: "unit", changeId: C1, unitId: U3 });
    expect(counting.requestReads() - reads).toBe(1);
    expect(byUnit.map((r) => r.id)).toEqual([u.id]);
  });

  test("Rows carry origin and answer", async () => {
    h = await setupRequests();
    const g = must(await h.service.open(gate("define-gate")));
    h.clock.advance(1000);
    await answerStored(h, g.id, "approve", { notes: "good" });
    h.clock.advance(1000);
    must(await h.service.open(question()));
    const [answered, open] = await h.service.listByItem(P1, { kind: "change", changeId: C1 });
    expect(answered?.origin).toEqual({ phaseId: "define", phaseKind: "specify", iteration: 1 });
    expect(answered?.answer).toEqual({
      optionId: "approve",
      label: present(g.content.options.find((o) => o.id === "approve")?.label, "label"),
      notes: "good",
      at: new Date("2026-12-21T10:00:01Z"),
    });
    expect(open).not.toHaveProperty("answer");
  });

  test("Own answer in a row", async () => {
    h = await setupRequests();
    const q = must(await h.service.open(question({}, { allowOwnAnswer: true })));
    await answerStored(h, q.id, "own", { ownAnswer: "use the socket address" });
    const [row] = await h.service.listByItem(P1, { kind: "change", changeId: C1 });
    expect(row?.answer).toEqual({
      optionId: "own",
      ownAnswer: "use the socket address",
      notes: "",
      at: new Date("2026-12-21T10:00:00Z"),
    });
  });
});
