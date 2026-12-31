import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { approvalOrder, decideApproved } from "../../src/domain/approval.ts";
import { contextOf } from "../../src/domain/context.ts";
import { planEffects } from "../../src/domain/effects.ts";
import type { Brief, ShapingOutcome } from "../../src/domain/shaping.ts";
import { active, facts, inReview, issueSource, proposed, sid, types } from "./testkit.ts";

const cid = (n: string) => idOf("change", n);
const brief = (b: Partial<Brief>): Brief => ({ decisions: [], changes: [], amendments: [], ...b });
const shapingWith = (b: Brief) => inReview(b);

describe("approvalOrder", () => {
  test("dependencies first, ties by index", () => {
    const changes = [
      proposed("a", { dependsOn: [{ proposed: 2 }] }),
      proposed("b"),
      proposed("c", { dependsOn: [{ proposed: 1 }] }),
    ];
    expect(approvalOrder(changes)).toEqual([1, 2, 0]);
  });
  test("existing change dependencies do not constrain the order", () => {
    expect(
      approvalOrder([proposed("a", { dependsOn: [{ change: cid("c9") }] }), proposed("b")]),
    ).toEqual([0, 1]);
  });
});

describe("decideApproved", () => {
  const outcome: ShapingOutcome = {
    created: [{ id: cid("c1"), name: "rate-limit", index: 0 }],
    amended: [],
  };
  const approvedBrief = brief({ changes: [proposed("request-limit")] });
  test("stores the approved brief", () => {
    const d = decideApproved(inReview(), approvedBrief, outcome, facts());
    expect(d.ok && d.value.shaping.brief).toEqual(approvedBrief);
  });
  test("approves from review with created ids on the event", () => {
    const d = decideApproved(inReview(), approvedBrief, outcome, facts());
    expect(d.ok && d.value.shaping.state).toMatchObject({ stage: "approved", outcome });
    expect(d.ok && d.value.events[0]?.payload).toEqual({ shapingId: sid, changeIds: [cid("c1")] });
    expect(d.ok && types(d.value.events)).toEqual(["shaping.approved"]);
  });
  test("refusals", () => {
    const code = (d: ReturnType<typeof decideApproved>) => (d.ok ? "ok" : d.error.code);
    expect(code(decideApproved(inReview(), approvedBrief, outcome, facts("agent")))).toBe(
      "actor-not-allowed",
    );
    expect(code(decideApproved(active(), approvedBrief, outcome, facts()))).toBe("not-in-review");
  });
});

describe("planEffects", () => {
  const keyOf = (e: { key: string }) => e.key;
  test("covered created change: label and comment ending with the marker", () => {
    const s = shapingWith(brief({ changes: [proposed("rate-limit", { covers: [12] })] }));
    const out: ShapingOutcome = {
      created: [{ id: cid("c1"), name: "rate-limit", index: 0 }],
      amended: [],
    };
    const fx = planEffects(s, [issueSource(12)], out);
    expect(fx.map((e) => e.kind)).toEqual(["shaping.issue-label", "shaping.issue-comment"]);
    expect(fx.map(keyOf)).toEqual([
      "shaping:s-1:label:12:livespec:rate-limit",
      "shaping:s-1:comment:12",
    ]);
    const comment = fx[1]?.payload;
    expect(
      comment &&
        "body" in comment &&
        comment.body.endsWith("\n<!-- livespec:shaping:s-1:comment:12 -->"),
    ).toBe(true);
    expect(comment && "body" in comment && comment.body).toContain("rate-limit");
  });
  test("amendment label uses the existing name", () => {
    const s = shapingWith(
      brief({ amendments: [{ changeId: cid("c5"), note: "n", covers: [10] }] }),
    );
    const out: ShapingOutcome = { created: [], amended: [{ id: cid("c5"), name: "add-login" }] };
    const fx = planEffects(s, [], out);
    expect(fx.map(keyOf)).toEqual([
      "shaping:s-1:label:10:livespec:add-login",
      "shaping:s-1:comment:10",
    ]);
  });
  test("an uncovered created change gets one issue effect", () => {
    const s = shapingWith(brief({ changes: [proposed("audit-log")] }));
    const out: ShapingOutcome = {
      created: [{ id: cid("c2"), name: "audit-log", index: 0 }],
      amended: [],
    };
    const fx = planEffects(s, [], out);
    expect(fx.map(keyOf)).toEqual(["shaping:s-1:issue:c2"]);
    expect(fx[0]?.payload).toMatchObject({ label: "livespec:audit-log" });
  });
  test("the change-issue title is capped at 120 characters", () => {
    const s = shapingWith(
      brief({ changes: [proposed("audit-log", { intent: `${"x".repeat(200)}\nmore` })] }),
    );
    const out: ShapingOutcome = {
      created: [{ id: cid("c2"), name: "audit-log", index: 0 }],
      amended: [],
    };
    const p = planEffects(s, [], out)[0]?.payload;
    const title = p && "title" in p ? p.title : "";
    expect(title).toBe(`${"x".repeat(119)}…`);
    expect(title.length).toBe(120);
  });
  test("an uncovered source issue's comment names every change", () => {
    const s = shapingWith(brief({ changes: [proposed("a"), proposed("b")] }));
    const out: ShapingOutcome = {
      created: [
        { id: cid("c1"), name: "a", index: 0 },
        { id: cid("c2"), name: "b", index: 1 },
      ],
      amended: [],
    };
    const comment = planEffects(s, [issueSource(7)], out).find(
      (e) => e.kind === "shaping.issue-comment",
    );
    const body = comment?.payload && "body" in comment.payload ? comment.payload.body : "";
    expect(body).toContain("`a`");
    expect(body).toContain("`b`");
  });
  test("no-change reason comment", () => {
    const s = shapingWith(brief({ noChangeReason: "already fixed" }));
    const fx = planEffects(s, [issueSource(12)], {
      created: [],
      amended: [],
      noChangeReason: "already fixed",
    });
    expect(fx.map((e) => e.kind)).toEqual(["shaping.issue-comment"]);
    const p = fx[0]?.payload;
    expect(p && "body" in p && p.body).toContain("already fixed");
  });
  test("message-only no-change plans nothing", () => {
    const s = shapingWith(brief({ noChangeReason: "x" }));
    const msg = { kind: "message" as const, messageId: "m-1", version: "1" };
    expect(planEffects(s, [msg], { created: [], amended: [], noChangeReason: "x" })).toEqual([]);
  });
  test("an uncovered related issue gets nothing", () => {
    const s = shapingWith(brief({ changes: [proposed("a", { covers: [12] })] }));
    const out: ShapingOutcome = { created: [{ id: cid("c1"), name: "a", index: 0 }], amended: [] };
    const fx = planEffects(s, [issueSource(12)], out);
    expect(fx.every((e) => "issue" in e.payload && e.payload.issue === 12)).toBe(true);
  });
});

describe("contextOf", () => {
  test("carries intent, decisions, findings and source versions", () => {
    const s = shapingWith(
      brief({
        decisions: ["keep the default at 100"],
        changes: [proposed("rate-limit", { covers: [12], affected: ["cap#limit"] })],
      }),
    );
    const ctx = contextOf(
      s,
      0,
      [issueSource(12, "v1")],
      [
        {
          seq: 1,
          claim: "limit is missing",
          status: "confirmed",
          evidence: [],
          round: 1,
          recordedAt: new Date(0),
        },
      ],
    );
    expect(ctx.summary).toContain("intent of rate-limit");
    expect(ctx.summary).toContain("keep the default at 100");
    expect(ctx.summary).toContain("limit is missing");
    expect(ctx.references).toContain("issue#12@v1");
    expect(ctx.references).toContain("cap#limit");
  });
  test("uses the latest version of a source", () => {
    const s = shapingWith(brief({ changes: [proposed("a")] }));
    const ctx = contextOf(s, 0, [issueSource(12, "v1"), issueSource(12, "v2")], []);
    expect(ctx.references).toEqual(["issue#12@v2"]);
  });
});
