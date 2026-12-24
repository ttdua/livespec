import { EFFORTS, SESSION_ROLES } from "@livespec/contracts";
import * as v from "valibot";

const labelledReference = v.object({
  label: v.string(),
  ref: v.exactOptional(v.string()),
  itemKind: v.exactOptional(v.string()),
});

const relatedItem = v.variant("kind", [
  v.object({
    kind: v.literal("dialog"),
    ref: v.object({ kind: v.string(), id: v.string() }),
    title: v.string(),
    state: v.string(),
    note: v.exactOptional(v.string()),
  }),
  v.object({
    kind: v.literal("reference"),
    ...labelledReference.entries,
    note: v.exactOptional(v.string()),
  }),
]);

const groups = v.array(
  v.object({ id: v.string(), label: v.string(), items: v.array(relatedItem) }),
);

const finding = v.object({
  seq: v.number(),
  claim: v.string(),
  status: v.picklist(["confirmed", "refuted", "unclear"]),
  evidence: v.array(v.string()),
});

const outcome = v.variant("kind", [
  v.object({
    kind: v.literal("approved"),
    changes: v.array(labelledReference),
    noChangeReason: v.exactOptional(v.string()),
  }),
  v.object({ kind: v.literal("declined"), reason: v.string() }),
]);

const detailBlocks = v.array(
  v.variant("kind", [
    v.object({ kind: v.literal("text"), text: v.string() }),
    v.object({ kind: v.literal("output"), text: v.string(), cut: v.boolean() }),
    v.object({ kind: v.literal("list"), items: v.array(v.string()) }),
    v.object({ kind: v.literal("references"), items: v.array(labelledReference) }),
    v.object({ kind: v.literal("replaced") }),
  ]),
);

/** The part of every body the related panel shows. */
export const relatedBodySchema = v.object({ projectId: v.string(), groups });

/** One schema per item kind: the dialog stack hands a panel its `body` untyped. */
export const changeBodySchema = v.object({
  projectId: v.string(),
  status: v.string(),
  reasons: v.array(v.string()),
  actions: v.array(v.picklist(["pause", "resume", "interrupt", "new-session"])),
  groups,
});

export const shapingBodySchema = v.object({
  ...changeBodySchema.entries,
  findings: v.array(finding),
  outcome: v.exactOptional(outcome),
});

export const sessionBodySchema = v.object({
  projectId: v.string(),
  label: v.string(),
  role: v.picklist(SESSION_ROLES),
  state: v.picklist(["pending", "starting", "idle", "running", "resting", "closed", "failed"]),
  agent: v.exactOptional(v.string()),
  model: v.exactOptional(v.string()),
  effort: v.exactOptional(v.picklist(EFFORTS)),
  startedAt: v.string(),
  endedAt: v.exactOptional(v.string()),
  held: v.boolean(),
  canStop: v.boolean(),
  groups,
});

export const rowDetailSchema = v.object({
  brief: detailBlocks,
  report: detailBlocks,
  documents: detailBlocks,
});
