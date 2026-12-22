import { describe, expect, test } from "bun:test";
import { idOf, type ShapingId } from "@livespec/contracts";
import { decideActivate } from "../../src/domain/activation.ts";
import { decideRequestChanges, decideSubmitBrief, decideDecline } from "../../src/domain/review.ts";
import { checkReviewDecision } from "../../src/domain/review-guard.ts";
import { decideOpen } from "../../src/domain/open.ts";
import {
  decideAddSources,
  decideRecordFindings,
  decideRecordRelated,
  toFindings,
} from "../../src/domain/records.ts";
import { deriveShapingStatus } from "../../src/domain/status.ts";
import type { Decision } from "../../src/domain/decision.ts";
import {
  PIN,
  active,
  approved,
  declined,
  facts,
  inReview,
  issueSource,
  noChangeBrief,
  pid,
  queued,
  sid,
  types,
} from "./testkit.ts";

const input = { projectId: pid, title: "T", sources: [issueSource(12)] };
const ctx = (activeCount: number, limit = 2, q = false) => ({
  id: sid satisfies ShapingId,
  pin: PIN,
  activeCount,
  limit,
  queued: q,
});
const code = (d: Decision) => (d.ok ? "ok" : d.error.code);
const req = idOf("request", "r-1");

describe("decideOpen", () => {
  test("active below the limit: activated row and event", () => {
    const d = decideOpen(input, ctx(1), facts());
    expect(d.ok && d.value.shaping.state.stage).toBe("active");
    expect(d.ok && d.value.steps.map((s) => s.kind)).toEqual(["opened", "activated"]);
    expect(d.ok && types(d.value.events)).toEqual(["shaping.opened", "shaping.activated"]);
    expect(d.ok && d.value.shaping.pin).toEqual(PIN);
  });
  test("queued at the limit: no activation", () => {
    const d = decideOpen(input, ctx(2), facts());
    expect(d.ok && d.value.shaping.state.stage).toBe("queued");
    expect(d.ok && d.value.steps.map((s) => s.kind)).toEqual(["opened"]);
    expect(d.ok && types(d.value.events)).toEqual(["shaping.opened"]);
  });
  test("queued when another Shaping waits", () => {
    const d = decideOpen(input, ctx(0, 2, true), facts());
    expect(d.ok && d.value.shaping.state.stage).toBe("queued");
  });
});

describe("decideAddSources", () => {
  test("a new version of an issue is kept", () => {
    const d = decideAddSources(active(), [issueSource(12, "v1")], [issueSource(12, "v2")], facts());
    expect(d.ok && d.value.steps.map((s) => [s.kind, s.detail])).toEqual([["sources-added", "1"]]);
  });
  test("same source twice records once", () => {
    const d = decideAddSources(
      active(),
      [issueSource(12)],
      [issueSource(12), issueSource(12)],
      facts(),
    );
    expect(d.ok && d.value.steps).toEqual([]);
    expect(d.ok && d.value.events).toEqual([]);
  });
  test("allowed while queued and in review, refused when closed", () => {
    const s = [issueSource(1)];
    expect(code(decideAddSources(queued(), [], s, facts()))).toBe("ok");
    expect(code(decideAddSources(inReview(), [], s, facts()))).toBe("ok");
    expect(code(decideAddSources(approved(), [], s, facts()))).toBe("shaping-closed");
    expect(code(decideAddSources(declined(), [], s, facts()))).toBe("shaping-closed");
  });
});

describe("recording", () => {
  const finding = {
    claim: "c",
    status: "confirmed" as const,
    evidence: [{ kind: "link" as const, url: "u" }],
  };
  test("refusals by stage", () => {
    const run = (s: ReturnType<typeof queued>) =>
      [decideRecordRelated(s, [], facts()), decideRecordFindings(s, [finding], facts())].map(code);
    expect(run(queued())).toEqual(["shaping-queued", "shaping-queued"]);
    expect(run(inReview())).toEqual(["brief-in-review", "brief-in-review"]);
    expect(run(approved())).toEqual(["shaping-closed", "shaping-closed"]);
    expect(run(active())).toEqual(["ok", "ok"]);
  });
  test("findings carry the current round", () => {
    const stored = toFindings(active({ round: 2 }), [finding], 3, facts());
    expect(stored[0]).toMatchObject({ seq: 3, round: 2 });
  });
  test("steps carry counts and events", () => {
    const d = decideRecordFindings(active(), [finding, finding], facts());
    expect(d.ok && d.value.steps[0]?.detail).toBe("2");
    expect(d.ok && d.value.events[0]?.payload).toEqual({
      shapingId: sid,
      step: "findings-recorded",
    });
    expect(d.ok && d.value.shaping.version).toBe(2);
  });
});

describe("review", () => {
  test("submit brief refused by stage", () => {
    const b = noChangeBrief();
    expect(code(decideSubmitBrief(queued(), b, req, facts()))).toBe("shaping-queued");
    expect(code(decideSubmitBrief(inReview(), b, req, facts()))).toBe("brief-in-review");
    expect(code(decideSubmitBrief(declined(), b, req, facts()))).toBe("shaping-closed");
  });
  test("submit brief enters review with the request id", () => {
    const d = decideSubmitBrief(active(), noChangeBrief(), req, facts("agent"));
    expect(d.ok && d.value.shaping.state).toMatchObject({ review: { requestId: req } });
    expect(d.ok && d.value.steps[0]).toMatchObject({
      kind: "brief-submitted",
      detail: "r-1",
      round: 1,
    });
  });
  test("request changes increments the round and clears the review", () => {
    const d = decideRequestChanges(inReview(), "split", facts());
    expect(d.ok && d.value.shaping.round).toBe(2);
    expect(d.ok && "review" in d.value.shaping.state).toBe(false);
    expect(d.ok && d.value.steps[0]).toMatchObject({
      kind: "changes-requested",
      detail: "split",
      round: 1,
    });
  });
  test("blank note and reason are invalid after the state checks", () => {
    const n = decideRequestChanges(inReview(), " ", facts());
    expect(!n.ok && n.error.details).toEqual({
      issues: [{ path: "note", message: "must be a non-empty string" }],
    });
    expect(code(decideRequestChanges(active(), " ", facts()))).toBe("not-in-review");
    expect(code(decideDecline(active(), "", facts()))).toBe("invalid-shaping");
  });
  test("decline from queued, active and in review", () => {
    for (const s of [queued(), active(), inReview()]) {
      const d = decideDecline(s, "dup", facts());
      expect(d.ok && d.value.shaping.state).toMatchObject({ stage: "declined", reason: "dup" });
      expect(d.ok && types(d.value.events)).toEqual(["shaping.declined"]);
    }
  });
  test("refusal order for the review decisions", () => {
    const ops = ["approve", "request-changes", "decline"] as const;
    const table = (s: ReturnType<typeof active>, actor: "user" | "agent") =>
      ops.map((op) => {
        const r = checkReviewDecision(s, actor, op);
        return r.ok ? "ok" : r.error.code;
      });
    expect(table(inReview(), "agent")).toEqual([
      "actor-not-allowed",
      "actor-not-allowed",
      "actor-not-allowed",
    ]);
    expect(table(declined(), "agent")).toEqual([
      "actor-not-allowed",
      "actor-not-allowed",
      "actor-not-allowed",
    ]);
    expect(table(declined(), "user")).toEqual([
      "shaping-closed",
      "shaping-closed",
      "shaping-closed",
    ]);
    expect(table(active(), "user")).toEqual(["not-in-review", "not-in-review", "ok"]);
    expect(table(queued(), "user")).toEqual(["not-in-review", "not-in-review", "ok"]);
    expect(table(inReview(), "user")).toEqual(["ok", "ok", "ok"]);
  });
});

describe("decideActivate", () => {
  test("queued becomes active with a row and event", () => {
    const d = decideActivate(queued(), facts("application"));
    expect(d.ok && d.value.shaping.state.stage).toBe("active");
    expect(d.ok && d.value.steps.map((s) => s.kind)).toEqual(["activated"]);
    expect(d.ok && types(d.value.events)).toEqual(["shaping.activated"]);
  });
  test("an active Shaping is left alone", () => {
    const d = decideActivate(active(), facts("application"));
    expect(d.ok && d.value.steps).toEqual([]);
  });
});

describe("deriveShapingStatus", () => {
  test("each status from its facts", () => {
    const none = { findings: 0, pending: false };
    expect([
      deriveShapingStatus(queued(), none),
      deriveShapingStatus(active(), none),
      deriveShapingStatus(active(), { findings: 1, pending: false }),
      deriveShapingStatus(active(), { findings: 0, pending: true }),
      deriveShapingStatus(inReview(), none),
      deriveShapingStatus(approved(), none),
      deriveShapingStatus(declined(), none),
    ]).toEqual([
      "queued",
      "investigating",
      "discussing",
      "waiting-for-you",
      "waiting-for-you",
      "approved",
      "declined",
    ]);
  });
});
