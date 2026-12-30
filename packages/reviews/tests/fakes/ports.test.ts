import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import { createTestStore } from "@livespec/store/testing";
import type { ReviewsDb } from "../../src/server/deps.ts";
import { reviewsMigrations } from "../../src/store/index.ts";
import { CHANGE, PROJECT } from "../testing/builders.ts";
import {
  FakeChangeHeads,
  FakeFindingDecisions,
  FakeFixEvidence,
  FakeFollowUpWork,
  FakeHandoffInputs,
  FakeReviewLimits,
  FakeReviewRequests,
} from "./ports.ts";

const decisionReq = {
  projectId: PROJECT,
  changeId: CHANGE,
  findingRef: "finding:f1",
  title: "t",
  reason: "r",
  consequences: { "fix-here": "a", "new-change": "b", shaping: "c", skip: "d" },
  key: "finding:f1:decision:1",
};

async function reviewRequests() {
  const store = await createTestStore<ReviewsDb>({ modules: [reviewsMigrations] });
  const decisions = new FakeFindingDecisions();
  const requests = new FakeReviewRequests(store.db, new ManualClock(new Date(0)), decisions);
  return { requests, decisions, dispose: () => store.dispose() };
}

describe("reviews port fakes", () => {
  test("a rolled back transaction drops the requests and withdrawals", async () => {
    const h = await reviewRequests();
    try {
      const run = h.requests.transact(async (_unit, open) => {
        await open.raiseStuck({
          projectId: PROJECT,
          changeId: CHANGE,
          subject: "s",
          rounds: 3,
          key: "k",
        });
        const opened = await open.openDecision(decisionReq);
        if (opened.ok) await open.withdrawDecision(opened.value, "fixed");
        throw new Error("boom");
      });
      await expect(run).rejects.toThrow("boom");
      expect(h.requests.stuck).toEqual([]);
      expect(h.decisions.opened).toEqual([]);
      expect(h.decisions.withdrawn).toEqual([]);
      expect(await h.decisions.answered([idOf("request", "decision-1")])).toEqual(new Map());
    } finally {
      await h.dispose();
    }
  });

  test("withdrawing an answered decision leaves its answer", async () => {
    const d = new FakeFindingDecisions();
    const id = idOf("request", "q1");
    d.setAnswer(id, { option: "skip" });
    await d.withdraw(id, "fixed");
    expect(await d.answered([id])).toEqual(new Map([[id, { option: "skip" }]]));
    expect(d.withdrawn).toEqual([]);
  });

  test("defaults: 3 rounds, unverified commits, unresolved refs, head-0", async () => {
    expect(await new FakeReviewLimits().reviewRounds(CHANGE)).toBe(3);
    const fix = new FakeFixEvidence();
    expect(await fix.commitVerified(CHANGE, "c1", "h")).toBe(false);
    expect(await fix.refVersion(PROJECT, "ref:req/r-1")).toBeUndefined();
    fix.setRefVersion(PROJECT, "ref:req/r-1", 2);
    expect(await fix.refVersion(PROJECT, "ref:req/r-1")).toBe(2);
    expect(await new FakeChangeHeads().head(CHANGE)).toBe("head-0");
  });

  test("Stuck requests are idempotent by key and pending until answered", async () => {
    const h = await reviewRequests();
    try {
      const r = h.requests;
      const req = { projectId: PROJECT, changeId: CHANGE, subject: "s", rounds: 3, key: "k" };
      const id = await r.raiseStuck(req);
      expect(await r.raiseStuck(req)).toBe(id);
      expect(await r.stuckAnswer(CHANGE, id)).toBe("pending");
      r.setAnswer(id, "continue");
      expect(await r.stuckAnswer(CHANGE, id)).toBe("continue");
    } finally {
      await h.dispose();
    }
  });

  test("decisions: idempotent open, refusal, withdrawal answers withdrawn", async () => {
    const d = new FakeFindingDecisions();
    const req = decisionReq;
    const opened = await d.open(req);
    expect(await d.open(req)).toEqual(opened);
    d.setRefusal("no");
    const refused = await d.open({ ...req, key: "other" });
    expect(!refused.ok && refused.error.code).toBe("invalid-request");
    if (!opened.ok) throw new Error("not opened");
    await d.withdraw(opened.value, "fixed");
    expect(await d.answered([opened.value, idOf("request", "q9")])).toEqual(
      new Map([[opened.value, "withdrawn"]]),
    );
  });

  test("follow-up creators are idempotent and can fail", async () => {
    const f = new FakeFollowUpWork();
    const req = {
      projectId: PROJECT,
      name: "n",
      priority: "p",
      summary: "s",
      references: [],
      key: "k",
    };
    const first = await f.createChange(req);
    expect(await f.createChange(req)).toEqual(first);
    f.setFailure("unavailable");
    const failed = await f.openShaping({
      projectId: PROJECT,
      title: "t",
      ref: "r",
      content: "c",
      key: "k2",
    });
    expect(!failed.ok && failed.error.code).toBe("unavailable");
  });

  test("handoff enqueues once per key, is held by its session and can fail", async () => {
    const h = new FakeHandoffInputs();
    expect(await h.held(CHANGE)).toBeUndefined();
    const sessionId = idOf("session", "s-1");
    h.setSession(CHANGE, sessionId);
    h.setContext(CHANGE, "text");
    const req = { projectId: PROJECT, sessionId, key: "finding:f1:handoff", text: "t" };
    await h.enqueue(req);
    await h.enqueue(req);
    expect(h.enqueued).toEqual([req]);
    expect(await h.held(CHANGE)).toEqual({
      session: sessionId,
      context: "text",
      handoffs: new Set([idOf("finding", "f1")]),
    });
    h.failNext();
    await expect(h.enqueue({ ...req, key: "finding:f2:handoff" })).rejects.toThrow(
      "handoff enqueue failed",
    );
  });
});
