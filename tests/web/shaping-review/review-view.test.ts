import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  reviewedBrief,
  reviewView,
  type ReviewSources,
} from "../../../apps/web/src/lib/features/shaping-review/domain/review-view.ts";
import { brief, LOGIN, proposed } from "./briefs.ts";

const ID = idOf("request", "request_1");
const NEXT = idOf("request", "request_2");
const AT = { version: "7", contentVersion: "1|" };

const request = (stage: "open" | "answered" | "changes-requested"): ReviewSources["request"] => ({
  id: ID,
  projectId: idOf("project", "p"),
  state:
    stage === "open"
      ? { stage, awaitingRevision: false }
      : stage === "changes-requested"
        ? { stage, at: new Date(1) }
        : {
            stage,
            answer: {
              optionId: "approve",
              notes: "",
              comments: [],
              at: new Date(1),
              actor: "user",
            },
          },
  content: {
    ask: "Approve?",
    whyNow: "Done",
    evidence: [],
    options: [],
    briefing: [{ text: "Change rate-limit (normal): cap", evidence: [] }],
    ifNotAnswered: { blocking: true, onLater: "Waits" },
    allowOwnAnswer: false,
  },
});

const finding = (seq: number, round: number) => ({
  seq,
  round,
  claim: `claim ${seq}`,
  status: "confirmed" as const,
  evidence: [],
  recordedAt: new Date(0),
});

const submitted = (detail: string, round: number) => ({
  kind: "brief-submitted" as const,
  detail,
  round,
});

const sources = (over: Partial<ReviewSources> = {}): ReviewSources => ({
  request: request("open"),
  shaping: {
    brief,
    state: { stage: "active", activatedAt: new Date(0) },
    findings: [finding(1, 1)],
  },
  steps: [submitted(ID, 1)],
  changes: [
    { id: LOGIN, name: "add-login" },
    { id: idOf("change", "change_other"), name: "other" },
  ],
  ...over,
});

const approved: ReviewSources["shaping"] = {
  brief: {
    ...brief,
    changes: [proposed("request-limit", { priority: "high" }), proposed("per-ip-cap")],
  },
  state: {
    stage: "approved",
    activatedAt: new Date(0),
    closedAt: new Date(1),
    outcome: {
      created: [
        { id: idOf("change", "change_b"), name: "per-ip-cap-2", index: 1 },
        { id: idOf("change", "change_a"), name: "request-limit", index: 0 },
      ],
      amended: [],
    },
  },
  findings: [],
};

const shown = (s: ReviewSources, preview: readonly string[] = []) => {
  const view = reviewView(s, AT, preview);
  if (view.content.kind !== "brief") throw new Error("replaced");
  return view.content;
};

describe("review view", () => {
  test("Brief is shown in full", () => {
    const view = reviewView(sources(), AT, ["rate-limit", "per-ip-cap"]);
    expect(view).toEqual({
      requestId: ID,
      projectId: "p",
      version: "7",
      contentVersion: "1|",
      content: {
        kind: "brief",
        brief,
        findings: [finding(1, 1)],
        changeNames: { [LOGIN]: "add-login" },
        names: ["rate-limit", "per-ip-cap"],
        closed: false,
      },
    });
  });

  test("names of depended-on changes are resolved, and an unknown one is left out", () => {
    const gone = idOf("change", "change_gone");
    const other = idOf("change", "change_other");
    const depending = proposed("a", { dependsOn: [{ change: other }, { change: gone }] });
    const content = shown(
      sources({
        shaping: {
          brief: { ...brief, changes: [depending] },
          state: { stage: "active", activatedAt: new Date(0) },
          findings: [],
        },
      }),
    );
    expect(content.changeNames).toEqual({ [LOGIN]: "add-login", [other]: "other" });
  });

  test("Approved review shows what was created", () => {
    const content = shown(sources({ request: request("answered"), shaping: approved }), ["x", "y"]);
    expect(content.names).toEqual(["request-limit", "per-ip-cap-2"]);
    expect(content.closed).toBe(true);
    expect(content.brief.changes[0]).toMatchObject({ priority: "high", dependsOn: [] });
  });

  test("a review closed by Request changes has no names", () => {
    const content = shown(sources({ request: request("changes-requested") }), ["rate-limit"]);
    expect([content.names, content.closed]).toEqual([[], true]);
  });

  test("findings of a later round are left out", () => {
    const shaping = { ...sources().shaping, findings: [finding(1, 1), finding(2, 2)] };
    const content = shown(sources({ request: request("changes-requested"), shaping }));
    expect(content.findings.map((f) => f.seq)).toEqual([1]);
  });

  test("Review of round 1 after round 2", () => {
    const later = sources({
      request: request("changes-requested"),
      steps: [submitted(ID, 1), { kind: "changes-requested", round: 1 }, submitted(NEXT, 2)],
    });
    expect(reviewView(later, AT, []).content).toEqual({
      kind: "replaced",
      briefing: ["Change rate-limit (normal): cap"],
    });
    expect(reviewedBrief(ID, later.shaping.brief, later.steps)).toBeUndefined();
    expect(reviewedBrief(NEXT, later.shaping.brief, later.steps)).toEqual({ brief, round: 2 });
  });
});
