import { idOf } from "@livespec/contracts";
import type { GateSources } from "../../../apps/web/src/lib/features/define-gate/domain/gate-view.ts";
import { capability, items, ops, requirement } from "./docs.ts";

export const ASKED_AT = new Date(1000);
export const LATER = new Date(2000);
export const DRAFT_IDS = ["change-document:change_c", "spec-delta:change_c"];

export const living = [
  items.capability("a", capability("alpha", "Caps.", ["src/**"])),
  items.requirement("r1", requirement("a", "Cap", 1, "It SHALL cap.")),
];

export const rewrite = (text: string) =>
  ops.requirement("r1", "change", requirement("a", "Cap", 1, text));

export const draftOf = (updatedAt = ASKED_AT) => ({
  revision: 1,
  updatedAt,
  ops: [rewrite("It SHALL cap harder.")],
});

export const request: GateSources["request"] = {
  id: idOf("request", "request_1"),
  projectId: idOf("project", "p"),
  state: { stage: "open", awaitingRevision: false },
  evidence: DRAFT_IDS.map((id) => ({
    reference: { kind: "document", id, version: 1 },
    status: "current",
  })),
};

export const startedChange: GateSources["change"] = {
  state: {
    stage: "started",
    pin: { packId: "pack", versionId: "v1", number: 1 },
    phase: { phaseId: "define", kind: "specify", iteration: 1 },
    startedAt: ASKED_AT,
    changeIterations: 0,
    leftPlan: false,
    paused: false,
    mainSessionOpened: true,
    phaseIterations: {},
  },
};

export const mergedChange: GateSources["change"] = {
  state: { stage: "closed", outcome: { kind: "merged", sha: "abc" }, closedAt: LATER },
};

export const sources: GateSources = {
  request,
  change: startedChange,
  document: {
    changeId: idOf("change", "c"),
    version: 1,
    updatedAt: ASKED_AT,
    problem: "Bursts",
    design: "A counter",
  },
  draft: draftOf(),
  living,
  draftIds: DRAFT_IDS,
};

export const AT = { version: "7", contentVersion: "1|" };
