import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type RequestId } from "@livespec/contracts";
import { decideAnswer } from "../../src/domain/answer.ts";
import type {
  EvidenceResolution,
  RequestOrigin,
  RequestSubject,
} from "../../src/domain/request.ts";
import type { EvidenceResolver } from "../../src/server/ports.ts";
import { createRequestsService } from "../../src/server/requests-service.ts";
import {
  C1,
  P1,
  S1,
  U3,
  answerStored,
  codeOf,
  doc,
  gate,
  must,
  openedReview,
  present,
  question,
  raiseStuckStored,
  setupRequests,
  shapingReview,
  withdrawStored,
  type Harness,
} from "./test-support.ts";

const S2 = idOf("session", "s2");

let h: Harness;
beforeEach(async () => {
  h = await setupRequests();
});
afterEach(() => h.dispose());

const finding = (id: string, open: boolean, disposition?: string) => ({
  id,
  title: `finding ${id}`,
  severity: "minor",
  open,
  ...(disposition === undefined ? {} : { disposition }),
});
const specReview = (iteration = 1) =>
  ({ changeId: C1, phaseId: "define", iteration, review: "spec" }) as const;
const planReview = (iteration = 1) =>
  ({ changeId: C1, phaseId: "plan", iteration, review: "plan" }) as const;

const stored = (id: RequestId) => h.repo().get(id);
const allOpen = async () => h.repo().listWaiting(P1);

describe("open", () => {
  test("stores the question open and publishes request.opened", async () => {
    const r = must(await h.service.open(question()));
    expect(r.state).toEqual({ stage: "open", awaitingRevision: false });
    expect([r.round, r.revision, r.version]).toEqual([1, 1, 1]);
    expect(r.asker).toBe(S1);
    expect(await stored(r.id)).toEqual(r);
    expect(h.bus.published).toHaveLength(1);
    expect(h.bus.published[0]).toMatchObject({
      type: "request.opened",
      projectId: P1,
      payload: { requestId: r.id, kind: "question", changeId: C1 },
    });
    expect(h.tracer.spans[0]).toMatchObject({
      name: "requests.open",
      attributes: { "project.id": P1, "request.id": r.id },
    });
  });

  test("the same key returns the same request and publishes once", async () => {
    const first = must(await h.service.open(question({ key: "k1" })));
    const second = must(await h.service.open(question({ key: "k1" })));
    expect(second.id).toBe(first.id);
    expect(h.eventTypes()).toEqual(["request.opened"]);
  });

  test("a unit question keeps its subject and origin", async () => {
    const subject: RequestSubject = { kind: "change", changeId: C1, unitId: U3 };
    const origin: RequestOrigin = {
      phaseId: "build",
      phaseKind: "build",
      iteration: 2,
      unitId: U3,
      attempt: 1,
    };
    const r = must(await h.service.open(question({ subject, origin })));
    const back = present(await stored(r.id), "stored request");
    expect(back.subject).toEqual(subject);
    expect(back.origin).toEqual(origin);
  });

  test("a ship gate is stored with the single approve option", async () => {
    const r = must(await h.service.open(gate("ship-gate")));
    expect(r.content.options.map((o) => o.id)).toEqual(["approve"]);
    expect(h.findings.calls).toEqual([]);
  });

  test("an unresolved unit is listed alone and nothing is stored", async () => {
    const unit = { kind: "unit", id: "U9", version: 1 } as const;
    const requirement = { kind: "requirement", id: "R1", version: 1 } as const;
    h.evidence.set(unit, "missing");
    const r = await h.service.open(question({}, { evidence: [requirement, unit] }));
    expect(codeOf(r)).toBe("unresolved-evidence");
    expect(!r.ok && r.error.details).toEqual({ references: ["ref:unit/U9@1"] });
    expect(await allOpen()).toEqual([]);
    expect(h.bus.published).toEqual([]);
    expect(h.tracer.spans[0]?.attributes["error.code"]).toBe("unresolved-evidence");
  });

  test("Question about a Shaping is stored open with its shaping id and no origin", async () => {
    const shapingId = idOf("shaping", "s-1");
    const r = must(
      await h.service.open({
        projectId: P1,
        kind: "question",
        subject: { kind: "shaping", shapingId },
        asker: idOf("session", "sess-4"),
        content: question().content,
      }),
    );
    expect(r.state).toEqual({ stage: "open", awaitingRevision: false });
    expect(await stored(r.id)).toEqual(r);
    expect(h.bus.published[0]).toMatchObject({
      type: "request.opened",
      payload: { requestId: r.id, kind: "question", shapingId },
    });
  });

  test("a changed reference counts as resolved", async () => {
    h.evidence.set(doc(), "changed", 4);
    expect((await h.service.open(question())).ok).toBe(true);
  });

  test("a define gate with an open spec finding is refused and nothing is stored", async () => {
    h.findings.set(specReview(), [finding("f1", false), finding("f2", true)]);
    const r = await h.service.open(gate("define-gate"));
    expect(codeOf(r)).toBe("open-findings");
    expect(!r.ok && r.error.details).toEqual({ findings: [finding("f2", true)] });
    expect(h.findings.calls).toEqual([specReview()]);
    expect(await allOpen()).toEqual([]);
  });

  test("a plan gate with an open plan finding is refused", async () => {
    h.findings.set(planReview(), [finding("f1", true)]);
    expect(codeOf(await h.service.open(gate("plan-gate")))).toBe("open-findings");
    expect(h.findings.calls).toEqual([planReview()]);
  });

  test("a plan gate without a plan review opens", async () => {
    expect((await h.service.open(gate("plan-gate"))).ok).toBe(true);
  });

  test("One gate per phase iteration", async () => {
    const first = must(await h.service.open(gate("define-gate")));
    const second = await h.service.open(gate("define-gate"));
    expect(codeOf(second)).toBe("gate-already-open");
    expect(!second.ok && second.error.details).toEqual({ requestId: first.id });
    expect((await h.service.open(gate("define-gate", 2))).ok).toBe(true);
    await withdrawStored(h, first.id);
    expect((await h.service.open(gate("define-gate"))).ok).toBe(true);
  });

  test("Define gate after its approval", async () => {
    const first = must(await h.service.open(gate("define-gate")));
    await answerStored(h, first.id, "approve");
    const again = await h.service.open(gate("define-gate"));
    expect(codeOf(again)).toBe("gate-approved");
    expect(!again.ok && again.error.details).toEqual({ requestId: first.id });
    expect((await h.service.open(gate("define-gate", 2))).ok).toBe(true);
  });

  test("Plan gate after its approval", async () => {
    const first = must(await h.service.open(gate("plan-gate")));
    await answerStored(h, first.id, "approve");
    const again = await h.service.open(gate("plan-gate"));
    expect(codeOf(again)).toBe("gate-approved");
    expect(!again.ok && again.error.details).toEqual({ requestId: first.id });
    expect((await h.service.open(gate("plan-gate", 2))).ok).toBe(true);
  });

  test("Second Ship gate", async () => {
    const first = must(await h.service.open(gate("ship-gate")));
    await answerStored(h, first.id, "approve");
    const next = must(await h.service.open(gate("ship-gate")));
    expect(next.id).not.toBe(first.id);
    expect(next.state).toEqual({ stage: "open", awaitingRevision: false });
  });

  test("a Define gate approved while the evidence is loaded refuses the second one", async () => {
    const load = h.evidence.load.bind(h.evidence);
    h.evidence.load = async (projectId, refs) => {
      h.evidence.load = load;
      const first = must(await h.service.open(gate("define-gate")));
      await answerStored(h, first.id, "approve");
      return load(projectId, refs);
    };
    expect(codeOf(await h.service.open(gate("define-gate")))).toBe("gate-approved");
    expect(await h.repo().gates(C1, "define", 1)).toHaveLength(1);
  });

  test("the idempotency key wins over gate-already-open and gate-approved", async () => {
    const first = must(await h.service.open(gate("define-gate", 1, { key: "g" })));
    const again = must(await h.service.open(gate("define-gate", 1, { key: "g" })));
    expect(again.id).toBe(first.id);
    await answerStored(h, first.id, "approve");
    const afterApproval = must(await h.service.open(gate("define-gate", 1, { key: "g" })));
    expect(afterApproval.id).toBe(first.id);
  });

  test("an invalid request is refused before any port call", async () => {
    const r = await h.service.open(question({}, { ask: "" }));
    expect(codeOf(r)).toBe("incomplete-request");
    expect(h.evidence.calls).toEqual([]);
  });
});

describe("revise", () => {
  const newContent = (ask = "Which port?") => ({
    ask,
    whyNow: "Blocks the build",
    evidence: [doc("d2")],
    options: [{ id: "a", label: "Socket", consequence: "uses socket" }],
    ifNotAnswered: { blocking: true, onLater: "waits" },
  });

  test("the asker revises an open round and request.revised is published", async () => {
    const r = must(await h.service.open(question()));
    const next = must(await h.service.revise(r.id, newContent(), { sessionId: S1 }));
    expect([next.round, next.revision, next.version]).toEqual([1, 2, 2]);
    expect(next.content.ask).toBe("Which port?");
    expect(await stored(r.id)).toEqual(next);
    expect((await h.repo().rounds(r.id)).map((x) => x.content.ask)).toEqual(["Which port?"]);
    expect(h.bus.published.at(-1)).toMatchObject({
      type: "request.revised",
      payload: { requestId: r.id, round: 1, revision: 2 },
    });
  });

  test("an unresolvable reference is refused and nothing changes", async () => {
    const r = must(await h.service.open(question()));
    h.evidence.set(doc("d2"), "missing");
    const res = await h.service.revise(r.id, newContent(), { sessionId: S1 });
    expect(codeOf(res)).toBe("unresolved-evidence");
    expect(await stored(r.id)).toEqual(r);
    expect(h.eventTypes()).toEqual(["request.opened"]);
  });

  test("another session is refused not-the-asker", async () => {
    const r = must(await h.service.open(question()));
    const res = await h.service.revise(r.id, newContent(), { sessionId: idOf("session", "s2") });
    expect(codeOf(res)).toBe("not-the-asker");
  });

  test("Successor revises", async () => {
    const r = must(await h.service.open(question()));
    h.askers.replace(S1, S2);
    const next = must(await h.service.revise(r.id, newContent(), { sessionId: S2 }));
    expect([next.revision, next.content.ask, next.asker]).toEqual([2, "Which port?", S1]);
    expect(await stored(r.id)).toEqual(next);
  });

  test("Unrelated session is refused", async () => {
    const r = must(await h.service.open(question()));
    h.askers.replace(S1, S2);
    h.evidence.calls.length = 0;
    for (const sessionId of [idOf("session", "s3"), S1]) {
      const res = await h.service.revise(r.id, newContent(), { sessionId });
      expect(codeOf(res)).toBe("not-the-asker");
    }
    expect(await stored(r.id)).toEqual(r);
    expect(h.evidence.calls).toEqual([]);
    expect(h.eventTypes()).toEqual(["request.opened"]);
  });

  test("an asker replaced while the evidence is loaded is refused", async () => {
    const r = must(await h.service.open(question()));
    const load = h.evidence.load.bind(h.evidence);
    h.evidence.load = async (projectId, refs) => {
      h.askers.replace(S1, S2);
      return load(projectId, refs);
    };
    const res = await h.service.revise(r.id, newContent(), { sessionId: S1 });
    expect(codeOf(res)).toBe("not-the-asker");
    expect(await stored(r.id)).toEqual(r);
    expect(h.eventTypes()).toEqual(["request.opened"]);
  });

  test("a closed request is refused before the holder is read", async () => {
    const r = must(await h.service.open(question()));
    await withdrawStored(h, r.id);
    const res = await h.service.revise(r.id, newContent(), { sessionId: S2 });
    expect(codeOf(res)).toBe("request-closed");
    expect(codeOf(await h.service.reply(r.id, S2, "x"))).toBe("request-closed");
    expect(h.askers.calls).toEqual([]);
  });

  test("a gate revision runs the findings check again", async () => {
    const r = must(await h.service.open(gate("define-gate")));
    h.findings.set(specReview(), [finding("f1", true)]);
    const res = await h.service.revise(r.id, newContent(), { application: true });
    expect(codeOf(res)).toBe("open-findings");
  });

  test("an unknown id is request-not-found", async () => {
    const res = await h.service.revise(idOf("request", "nope"), newContent(), {
      application: true,
    });
    expect(codeOf(res)).toBe("request-not-found");
  });
});

describe("evidence the forge cannot confirm", () => {
  const issue = { kind: "issue", id: "12", version: 1 } as const;
  const missingUnit = { kind: "unit", id: "U9", version: 1 } as const;
  const detailsOf = (r: Awaited<ReturnType<typeof h.service.open>>) => !r.ok && r.error.details;

  test("Forge down while opening", async () => {
    h.evidence.setUnavailable(issue);
    const r = await h.service.open(question({}, { evidence: [doc(), issue] }));
    expect(codeOf(r)).toBe("evidence-unavailable");
    expect(detailsOf(r)).toEqual({ references: ["ref:issue/12@1"] });
    expect(await allOpen()).toEqual([]);
    expect(h.bus.published).toEqual([]);
    expect(h.tracer.spans[0]?.attributes["error.code"]).toBe("evidence-unavailable");
  });

  test("Missing evidence is reported first", async () => {
    h.evidence.set(missingUnit, "missing");
    h.evidence.setUnavailable(issue);
    const r = await h.service.open(question({}, { evidence: [issue, missingUnit] }));
    expect(codeOf(r)).toBe("unresolved-evidence");
    expect(detailsOf(r)).toEqual({ references: ["ref:unit/U9@1"] });
  });

  test("Claim that could not be checked", async () => {
    h.evidence.setUnavailable(issue);
    const briefing = [{ text: "The issue says so", evidence: [issue] }];
    const r = must(await h.service.open(question({}, { briefing })));
    expect(r.state).toEqual({ stage: "open", awaitingRevision: false });
    expect(must(await h.service.get(r.id)).claims.map((c) => c.support)).toEqual(["unsupported"]);
  });

  test("a reference that resolves is accepted although it could not be checked", async () => {
    h.evidence.setUnavailable(issue);
    h.evidence.set(issue, "current");
    expect((await h.service.open(question({}, { evidence: [issue] }))).ok).toBe(true);
  });

  test("a reference that the load makes resolve opens the request", async () => {
    h.evidence.set(issue, "missing");
    const load = h.evidence.load.bind(h.evidence);
    h.evidence.load = async (projectId, refs) => {
      const unchecked = await load(projectId, refs);
      h.evidence.set(issue, "current");
      return unchecked;
    };
    expect((await h.service.open(question({}, { evidence: [issue] }))).ok).toBe(true);
  });

  test("Forge down while revising", async () => {
    const r = must(await h.service.open(question()));
    h.evidence.setUnavailable(issue);
    const res = await h.service.revise(
      r.id,
      { ...r.content, evidence: [issue] },
      { sessionId: S1 },
    );
    expect(codeOf(res)).toBe("evidence-unavailable");
    expect(await stored(r.id)).toEqual(r);
  });

  test("Repeated key while the forge is down", async () => {
    const raw = question({ key: "k1" }, { evidence: [issue] });
    const first = must(await h.service.open(raw));
    h.evidence.setUnavailable(issue);
    h.evidence.loads.length = 0;
    expect(must(await h.service.open(raw))).toEqual(first);
    expect(h.evidence.loads).toEqual([]);
  });

  test("evidence and claim references are loaded once each", async () => {
    const briefing = [{ text: "Both", evidence: [doc(), issue] }];
    must(await h.service.open(question({}, { evidence: [doc(), missingUnit], briefing })));
    expect(h.evidence.loads).toEqual([{ projectId: P1, refs: [doc(), missingUnit, issue] }]);
  });
});

describe("reply", () => {
  test("the asker's reply is stored in the thread without changing the request", async () => {
    const r = must(await h.service.open(question()));
    const m = must(await h.service.reply(r.id, S1, "because"));
    expect(m).toMatchObject({ seq: 1, author: "agent", text: "because" });
    expect(await h.repo().thread(r.id)).toEqual([m]);
    expect(await stored(r.id)).toEqual(r);
    expect(h.inputs.inputs).toEqual([]);
  });

  test("another session is refused", async () => {
    const r = must(await h.service.open(question()));
    expect(codeOf(await h.service.reply(r.id, idOf("session", "s2"), "x"))).toBe("not-the-asker");
  });
});

test("Successor replies", async () => {
  const r = must(await h.service.open(question()));
  h.askers.replace(S1, S2);
  const reply = must(await h.service.reply(r.id, S2, "from the successor"));
  expect(codeOf(await h.service.reply(r.id, S1, "from the replaced one"))).toBe("not-the-asker");
  expect(await h.repo().thread(r.id)).toEqual([reply]);
});

test("Reply on a Shaping review", async () => {
  h.mainSessions.setShaping(idOf("shaping", "s-1"), idOf("session", "sh-1"));
  h.mainSessions.setShaping(idOf("shaping", "s-2"), idOf("session", "sh-9"));
  const r = await openedReview(h);
  const reply = must(await h.service.reply(r.id, idOf("session", "sh-1"), "because"));
  const other = await h.service.reply(r.id, idOf("session", "sh-9"), "not mine");
  expect(codeOf(other)).toBe("not-the-asker");
  expect(await h.repo().thread(r.id)).toEqual([reply]);
});

test("a change request without an asker takes the reply of the change's main session", async () => {
  h.mainSessions.set(C1, idOf("session", "s-9"));
  const id = await raiseStuckStored(h, {
    projectId: P1,
    changeId: C1,
    changeVersion: 1,
    origin: { phaseId: "build", phaseKind: "build", iteration: 4 },
    iterations: 4,
    reason: "Tests keep failing",
  });
  const reply = must(await h.service.reply(id, idOf("session", "s-9"), "because"));
  expect(codeOf(await h.service.reply(id, S1, "not mine"))).toBe("not-the-asker");
  expect(await h.repo().thread(id)).toEqual([reply]);
});

test("a failed recipient lookup of a reply names the lookup and its code only", async () => {
  const r = must(await h.service.open(question()));
  h.askers.holderOf = async () => {
    throw new Error("boom secret");
  };
  await expect(h.service.reply(r.id, S1, "because")).rejects.toThrow(
    /^request recipient lookup failed: holder-failed$/,
  );
});

test("the service has no answering command", () => {
  const keys = Object.keys(h.service);
  for (const name of ["answer", "requestChanges", "discuss"]) expect(keys).not.toContain(name);
});

test("a resolver that queries the same store does not deadlock (ports outside the unit)", async () => {
  const real = h.evidence;
  const sameStore: EvidenceResolver = {
    async resolveMany(projectId, refs): Promise<readonly EvidenceResolution[]> {
      await h.store.db.selectFrom("request").select("id").execute();
      return real.resolveMany(projectId, refs);
    },
    async load(projectId, refs) {
      await h.store.db.selectFrom("request").select("id").execute();
      return real.load(projectId, refs);
    },
  };
  const service = createRequestsService({
    ...h.deps,
    evidence: sameStore,
  });
  const r = must(await service.open(gate("define-gate")));
  must(await service.revise(r.id, gate("define-gate").content, { application: true }));
  expect((await service.get(r.id)).ok).toBe(true);
}, 2000);

const decisionContent = {
  ask: "Finding: missing index",
  whyNow: "The finding has no fix in this change",
  options: [
    { id: "fix-here", label: "Fix in this change", consequence: "Reopens a unit" },
    { id: "new-change", label: "New change", consequence: "Creates a change" },
    { id: "shaping", label: "Open a Shaping", consequence: "Opens a Shaping" },
    { id: "skip", label: "Skip", consequence: "Leaves it", requiresNotes: true },
  ],
};
const decision = (key = "finding:f1:decision:1") =>
  question(
    {
      kind: "scope-decision",
      origin: { phaseId: "review", phaseKind: "review", iteration: 1 },
      key,
    },
    decisionContent,
  );

describe("option requiring notes", () => {
  test("is stored with the flag; other options read false", async () => {
    const r = must(await h.service.open(decision()));
    expect(r.content.options.map((o) => o.requiresNotes)).toEqual([false, false, false, true]);
    expect((await stored(r.id))?.content.options.map((o) => o.requiresNotes)).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });
});

describe("withdraw", () => {
  test("withdraws one request and publishes one request.withdrawn; a second call is closed", async () => {
    const r = must(await h.service.open(question()));
    const done = must(await h.service.withdraw(r.id, "finding fixed"));
    expect(done.state).toMatchObject({ stage: "withdrawn", reason: "finding fixed" });
    expect(h.eventTypes().filter((t) => t === "request.withdrawn")).toHaveLength(1);
    expect(codeOf(await h.service.withdraw(r.id, "again"))).toBe("request-closed");
    expect(h.eventTypes().filter((t) => t === "request.withdrawn")).toHaveLength(1);
  });

  test("an answered request is closed and an unknown id is not found", async () => {
    const r = must(await h.service.open(question()));
    await answerStored(h, r.id, "a");
    expect(codeOf(await h.service.withdraw(r.id, "x"))).toBe("request-closed");
    expect(codeOf(await h.service.withdraw(idOf("request", "nope"), "x"))).toBe(
      "request-not-found",
    );
  });
});

describe("finding decision", () => {
  test("opens idempotently with the review origin and answers like any scope decision", async () => {
    const first = must(await h.service.open(decision()));
    const second = must(await h.service.open(decision()));
    expect(second.id).toBe(first.id);
    expect(first.origin).toEqual({ phaseId: "review", phaseKind: "review", iteration: 1 });
    expect(first.asker).toBe(S1);
    expect(first.content.options.map((o) => o.id)).toEqual([
      "fix-here",
      "new-change",
      "shaping",
      "skip",
    ]);
    const decided = must(
      decideAnswer(
        first,
        { optionId: "new-change", contentVersion: "x" },
        { contentVersion: "x", findings: undefined, conditions: undefined },
        { now: h.clock.now(), eventId: () => idOf("event", "e1") },
      ),
    );
    expect(decided.events.map((e) => e.type)).toEqual(["request.answered"]);
    expect(decided.inputs[0]).toMatchObject({
      trigger: { kind: "answer", id: `request:${first.id}:answer` },
    });
  });
});

describe("a Shaping review belongs to its Shaping", () => {
  test("Shaping review is not opened by the service", async () => {
    const review = await openedReview(h);
    const published = h.bus.published.length;
    const results = [
      await h.service.open(shapingReview({ key: undefined })),
      await h.service.open(shapingReview()),
      await h.service.open({ kind: "shaping-review" }),
    ];
    expect(results.map(codeOf)).toEqual([
      "owned-by-shaping",
      "owned-by-shaping",
      "owned-by-shaping",
    ]);
    expect(await h.repo().listWaiting(P1)).toEqual([review]);
    expect(h.bus.published).toHaveLength(published);
  });

  test("Shaping review is not revised", async () => {
    const review = await openedReview(h);
    const results = [
      await h.service.revise(review.id, review.content, { application: true }),
      await h.service.revise(review.id, review.content, { sessionId: S1 }),
      await h.service.revise(review.id, {}, { application: true }),
    ];
    expect(results.map(codeOf)).toEqual([
      "owned-by-shaping",
      "owned-by-shaping",
      "owned-by-shaping",
    ]);
    expect(await h.repo().get(review.id)).toEqual(review);
  });

  test("Shaping review is not withdrawn alone", async () => {
    const review = await openedReview(h);
    const published = h.bus.published.length;
    expect(codeOf(await h.service.withdraw(review.id, "not needed"))).toBe("owned-by-shaping");
    expect(await h.repo().get(review.id)).toEqual(review);
    expect(h.bus.published).toHaveLength(published);
  });
});
