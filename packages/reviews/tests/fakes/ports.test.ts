import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, PROJECT, SESSION } from "../testing/builders.ts";
import {
  FakeChangeHeads,
  FakeFindingDecisions,
  FakeFixEvidence,
  FakeFollowUpWork,
  FakeHandoffInputs,
  FakeReviewLimits,
  FakeReviewRequests,
} from "./ports.ts";

describe("reviews port fakes", () => {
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
    const r = new FakeReviewRequests();
    const req = { projectId: PROJECT, changeId: CHANGE, subject: "s", rounds: 3, key: "k" };
    const id = await r.raiseStuck(req);
    expect(await r.raiseStuck(req)).toBe(id);
    expect(await r.stuckAnswer(CHANGE, id)).toBe("pending");
    r.setAnswer(id, "continue");
    expect(await r.stuckAnswer(CHANGE, id)).toBe("continue");
  });

  test("decisions: idempotent open, refusal, withdrawal answers withdrawn", async () => {
    const d = new FakeFindingDecisions();
    const req = {
      projectId: PROJECT,
      changeId: CHANGE,
      findingRef: "finding:f1",
      title: "t",
      reason: "r",
      consequences: { "fix-here": "a", "new-change": "b", shaping: "c", skip: "d" },
      key: "finding:f1:decision:1",
    };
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

  test("handoff enqueues once per key and can fail", async () => {
    const h = new FakeHandoffInputs();
    expect(await h.contextDelivered(CHANGE)).toBe(false);
    const req = { projectId: PROJECT, sessionId: SESSION, key: "k", text: "t" };
    await h.enqueue(req);
    await h.enqueue(req);
    expect(h.enqueued).toHaveLength(1);
    h.setFailing(true);
    await expect(h.enqueue({ ...req, key: "k2" })).rejects.toThrow("handoff enqueue failed");
  });
});
