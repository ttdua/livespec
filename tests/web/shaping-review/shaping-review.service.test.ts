import { describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok } from "@livespec/contracts";
import type { RequestView } from "@livespec/requests";
import type { ShapingDetail } from "@livespec/shapings";
import { itemVersion } from "../../../apps/web/src/lib/features/dialogs/domain.ts";
import { requestVersion } from "../../../apps/web/src/lib/features/requests/domain.ts";
import { createShapingReview } from "../../../apps/web/src/lib/features/shaping-review/server/shaping-review.service.ts";
import { digestOf } from "../../../apps/web/src/lib/server/digest.ts";
import { brief, own } from "./briefs.ts";

const ID = idOf("request", "request_1");
const SHAPING = idOf("shaping", "shaping_1");

const ANSWER = {
  optionId: "approve",
  notes: "",
  comments: [],
  at: new Date(1),
  actor: "user",
} as const;

const APPROVED = {
  ...brief,
  changes: brief.changes.map((change) => ({ ...change, base: `new-${change.base}` })),
};

const APPROVED_STATE: ShapingDetail["state"] = {
  stage: "approved",
  activatedAt: new Date(0),
  closedAt: new Date(1),
  outcome: {
    created: APPROVED.changes.map(({ base }, index) => ({
      id: idOf("change", `change_${index}`),
      name: base,
      index,
    })),
    amended: [],
  },
};

function review({
  kind = "shaping-review",
  approvedDuringRead = false,
}: { kind?: RequestView["kind"]; approvedDuringRead?: boolean } = {}) {
  const asked: (readonly string[])[] = [];
  let view: RequestView = {
    id: ID,
    projectId: idOf("project", "p"),
    kind,
    subject: { kind: "shaping", shapingId: SHAPING },
    origin: {},
    content: {
      ask: "Approve?",
      whyNow: "Done",
      evidence: [],
      options: [],
      briefing: [],
      ifNotAnswered: { blocking: true, onLater: "Waits" },
      allowOwnAnswer: false,
    },
    state: { stage: "open", awaitingRevision: false },
    round: 1,
    revision: 1,
    version: 1,
    openedAt: new Date(0),
    contentVersion: "1|shaping@1",
    rounds: [],
    thread: [],
    evidence: [],
    claims: [],
  };
  let shaping: ShapingDetail = {
    id: SHAPING,
    projectId: idOf("project", "p"),
    title: "Cap",
    openedAt: new Date(0),
    updatedAt: new Date(0),
    pin: { packId: "pack", versionId: "v1", number: 1 },
    round: 1,
    brief,
    state: { stage: "active", activatedAt: new Date(0), review: { requestId: ID } },
    version: 1,
    sources: [],
    related: [],
    findings: [],
    status: "waiting-for-you",
    referenceVersion: 1,
  };
  /** The user's answer: a new request `version` with the same `contentVersion`. */
  const approve = () => {
    view = { ...view, version: 2, state: { stage: "answered", answer: ANSWER } };
    shaping = { ...shaping, brief: APPROVED, state: APPROVED_STATE };
  };
  const service = createShapingReview({
    requests: {
      get: async (id) => (id === ID ? ok(view) : err(domainError("request-not-found", "no"))),
    },
    shapings: {
      get: async () => {
        const read = shaping;
        if (approvedDuringRead && view.version === 1) approve();
        return ok(read);
      },
      timeline: async () => [
        {
          shapingId: SHAPING,
          seq: 1,
          kind: "brief-submitted",
          at: new Date(0),
          actor: "agent",
          round: 1,
          detail: ID,
        },
      ],
    },
    changes: {
      listChanges: async () => [],
      previewNames: async (_, bases) => {
        asked.push(bases);
        return bases.map((base, i) => `${base}-${i + 1}`);
      },
    },
  });
  return { service, asked, request: () => view };
}

describe("shaping review service", () => {
  test("names are asked in approval order and returned in brief order", async () => {
    const { service, asked } = review();
    const view = await service.view(ID);
    expect(view?.content).toMatchObject({ names: ["rate-limit-1", "per-ip-cap-2"] });
    const reversed = [
      { ...own[0]!, dependsOn: [{ proposed: 1 }] },
      { ...own[1]!, dependsOn: [] },
    ];
    expect(await service.previewNames(ID, reversed)).toEqual(["rate-limit-2", "per-ip-cap-1"]);
    expect(asked.at(-1)).toEqual(["per-ip-cap", "rate-limit"]);
  });

  test("a review answered between the reads is read again", async () => {
    const { service, request } = review({ approvedDuringRead: true });
    const view = await service.view(ID);
    expect(view?.content).toMatchObject({
      closed: true,
      brief: APPROVED,
      names: ["new-rate-limit", "new-per-ip-cap"],
    });
    expect(view?.version).toBe(itemVersion(requestVersion(request(), digestOf)));
    expect(view?.contentVersion).toBe("1|shaping@1");
  });

  test("no names for edits that break a rule or do not fit the brief", async () => {
    const { service, asked } = review();
    for (const edits of [
      [{ ...own[0]!, dependsOn: [{ proposed: 1 }] }, own[1]!],
      [{ ...own[0]!, base: "Rate Limit" }, own[1]!],
      [own[0]!],
    ]) {
      expect(await service.previewNames(ID, edits), JSON.stringify(edits)).toBeNull();
    }
    expect(asked).toEqual([]);
  });

  test("Request of another kind", async () => {
    const question = review({ kind: "question" }).service;
    const unknown = idOf("request", "request_2");
    expect(await question.view(ID)).toBeUndefined();
    expect(await question.previewNames(ID, own)).toBeUndefined();
    expect(await review().service.view(unknown)).toBeUndefined();
    expect(await review().service.previewNames(unknown, own)).toBeUndefined();
  });
});
