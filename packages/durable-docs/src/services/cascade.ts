import type { DocId } from "@livespec/contracts";
import type { DeltaOp, RequirementBase, RequirementContent } from "../domain/records.ts";
import { compareCodePoints } from "../domain/text.ts";
import type { WriteContext } from "./checks.ts";
import type { Merged } from "./merge-op.ts";

/** Writes that follow from one merged write once a capability removal cascades (D10b). */
export type Cascade = {
  readonly put: DeltaOp | undefined;
  readonly drop: readonly DocId[];
};

function capabilityOf(content: unknown): DocId | undefined {
  return (content as RequirementContent | null)?.capabilityId;
}

/** Living requirements of a capability with their versions, by id. */
export function livingRequirementsOf(
  capabilityId: DocId,
  living: WriteContext["living"],
): readonly RequirementBase[] {
  return living
    .filter((i) => i.kind === "requirement" && i.content.capabilityId === capabilityId)
    .map((i) => ({ itemId: i.id, version: i.version }))
    .toSorted((a, b) => compareCodePoints(a.itemId, b.itemId));
}

/** Capability of a requirement op; a remove has no content, so it comes from the living item. */
function opCapability(op: DeltaOp, living: WriteContext["living"]): DocId | undefined {
  if (op.op !== "remove") return capabilityOf(op.content);
  return capabilityOf(living.find((i) => i.id === op.itemId)?.content);
}

function ownRequirementOps(capabilityId: DocId, ctx: WriteContext): readonly DocId[] {
  return ctx.ops
    .filter((o) => o.kind === "requirement" && opCapability(o, ctx.living) === capabilityId)
    .map((o) => o.itemId);
}

function removedCapability(merged: Merged, ctx: WriteContext): DocId | undefined {
  if ("drop" in merged) {
    const own = ctx.ops.find((o) => o.itemId === merged.drop);
    return own?.kind === "capability" ? merged.drop : undefined;
  }
  const { put } = merged;
  return put.kind === "capability" && put.op === "remove" ? put.itemId : undefined;
}

/** Drops the change's own requirement ops of a removed capability and records its bases. */
export function cascade(merged: Merged, ctx: WriteContext): Cascade {
  const put = "put" in merged ? merged.put : undefined;
  const capabilityId = removedCapability(merged, ctx);
  if (capabilityId === undefined) {
    return { put, drop: "drop" in merged ? [merged.drop] : [] };
  }
  const drop = [
    ...ownRequirementOps(capabilityId, ctx),
    ...("drop" in merged ? [merged.drop] : []),
  ];
  if (put === undefined) return { put, drop };
  return {
    put: { ...put, requirementBases: livingRequirementsOf(capabilityId, ctx.living) },
    drop,
  };
}
