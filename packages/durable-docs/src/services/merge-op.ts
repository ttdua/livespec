import type { ChangeId, DocId, ProjectId } from "@livespec/contracts";
import { capabilityIdOf, decisionNumberOf, positionOf, withoutContent } from "../domain/content.ts";
import { assertNever } from "../domain/exhaustive.ts";
import type { DeltaOp, NoContent, StoredTagged } from "../domain/records.ts";
import type { CheckedWrite, WriteContext } from "./checks.ts";

/** Effect of one write on the change's delta. */
export type Merged = { readonly put: DeltaOp } | { readonly drop: DocId };

type Target = { projectId: ProjectId; changeId: ChangeId; itemId: DocId };

function nextSeq(ops: readonly DeltaOp[]): number {
  return Math.max(0, ...ops.map((o) => o.seq)) + 1;
}

function nextPosition(capabilityId: DocId, ctx: WriteContext): number {
  const positions = [
    ...ctx.living.map((i) => i.content),
    ...ctx.ops.filter((o) => o.op !== "remove").map((o) => o.content),
  ]
    .filter((c) => capabilityIdOf(c) === capabilityId)
    .map((c) => positionOf(c) ?? 0);
  return Math.max(0, ...positions) + 1;
}

/** Position and number come from what the item already is; a new requirement goes last. */
function storedContent(w: CheckedWrite, ctx: WriteContext): StoredTagged | NoContent {
  const before = w.own?.content ?? w.living?.content;
  switch (w.kind) {
    case "requirement": {
      if (w.content === null) return withoutContent(w.kind);
      const position = positionOf(before) ?? nextPosition(w.content.capabilityId, ctx);
      return { kind: w.kind, content: { ...w.content, position } };
    }
    case "decision": {
      if (w.content === null) return withoutContent(w.kind);
      const number = decisionNumberOf(before);
      return { kind: w.kind, content: number === undefined ? w.content : { ...w.content, number } };
    }
    case "capability":
      return w.content === null ? withoutContent(w.kind) : { kind: w.kind, content: w.content };
    case "product":
    case "constraints":
      return w.content === null ? withoutContent(w.kind) : { kind: w.kind, content: w.content };
    case "glossary-term":
      return w.content === null ? withoutContent(w.kind) : { kind: w.kind, content: w.content };
    default:
      return assertNever(w);
  }
}

function opKind(w: CheckedWrite): DeltaOp["op"] {
  return w.own?.op === "add" ? "add" : w.op;
}

/** D3: one op per item; the first write's base version and write order stay; own adds stay adds. */
export function mergeOp(w: CheckedWrite, t: Target, ctx: WriteContext): Merged {
  if (w.op === "remove" && w.own?.op === "add") return { drop: t.itemId };
  const op = opKind(w);
  return {
    put: {
      ...t,
      ...storedContent(w, ctx),
      op,
      baseVersion: op === "add" ? null : (w.own?.baseVersion ?? w.living?.version ?? null),
      requirementBases: null,
      seq: ctx.ops.find((o) => o.itemId === t.itemId)?.seq ?? nextSeq(ctx.ops),
    },
  };
}
