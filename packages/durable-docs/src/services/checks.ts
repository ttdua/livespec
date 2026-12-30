import {
  domainError,
  err,
  isOneOf,
  ok,
  type DocId,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import { capabilityIdOf } from "../domain/content.ts";
import { withoutContent } from "../domain/content.ts";
import { decodeWritten } from "../decode/decode.ts";
import {
  DOC_KINDS,
  type DeltaOp,
  type DocItem,
  type DocKind,
  type NoContent,
  type WrittenContent,
} from "../domain/records.ts";
import type { DeltaWrite } from "./durable-docs.ts";

/** What a delta write is checked against: the living docs and the change's own ops. */
export type WriteContext = {
  readonly living: readonly DocItem[];
  readonly ops: readonly DeltaOp[];
};

/** A write that passed every `invalid-op` check. */
export type CheckedWrite = {
  readonly op: DeltaWrite["op"];
  /** `null` for an add: the id is assigned after the checks. */
  readonly itemId: DocId | null;
  readonly living: DocItem | undefined;
  readonly own: DeltaOp | undefined;
} & (WrittenContent | NoContent);

type Checked<T> = Result<T, DomainError<"invalid-op">>;

const NOT_REMOVABLE: ReadonlySet<DocKind> = new Set(["decision", "product", "constraints"]);
const SINGLETONS: ReadonlySet<DocKind> = new Set(["product", "constraints"]);

const invalid = (message: string) => err(domainError("invalid-op", message));

type Target = Pick<CheckedWrite, "kind" | "living" | "own">;

function resolveTarget(itemId: unknown, ctx: WriteContext): Checked<Target> {
  if (typeof itemId !== "string") return invalid("itemId must be a string");
  const own = ctx.ops.find((o) => o.itemId === itemId);
  if (own?.op === "remove") return invalid(`item ${itemId} is already removed by this change`);
  const living = ctx.living.find((i) => i.id === itemId);
  if (own?.op === "add") return ok({ kind: own.kind, living, own });
  if (living === undefined) return invalid(`item ${itemId} does not exist in the project`);
  return ok({ kind: living.kind, living, own });
}

function targetOf(w: DeltaWrite, ctx: WriteContext): Checked<Target> {
  if (w.op === "add") {
    if (!isOneOf(DOC_KINDS, w.kind)) return invalid(`unknown kind ${w.kind}`);
    return ok({ kind: w.kind, living: undefined, own: undefined });
  }
  const target = resolveTarget(w.itemId, ctx);
  if (target.ok && w.op === "change" && w.kind !== undefined && w.kind !== target.value.kind) {
    return invalid(`item ${w.itemId} is a ${target.value.kind}, not of the given kind`);
  }
  if (target.ok && w.op === "remove" && NOT_REMOVABLE.has(target.value.kind)) {
    return invalid(`a ${target.value.kind} cannot be removed`);
  }
  return target;
}

function hasSingleton(kind: DocKind, ctx: WriteContext): boolean {
  return (
    ctx.living.some((i) => i.kind === kind) ||
    ctx.ops.some((o) => o.kind === kind && o.op === "add")
  );
}

function capabilityState(id: DocId, ctx: WriteContext): "present" | "missing" | "removed" {
  const own = ctx.ops.find((o) => o.itemId === id);
  if (own?.op === "remove") return "removed";
  if (own?.kind === "capability") return "present";
  return ctx.living.some((i) => i.id === id && i.kind === "capability") ? "present" : "missing";
}

/** Capability of an existing requirement: from its own add op, else from the living item. */
function existingCapability(t: Target): DocId | undefined {
  return capabilityIdOf(t.own?.op === "add" ? t.own : t.living);
}

function checkRequirement(
  op: DeltaWrite["op"],
  t: Target,
  written: WrittenContent | NoContent,
  ctx: WriteContext,
): Checked<void> {
  const existing = existingCapability(t);
  const wanted = capabilityIdOf(written) ?? existing;
  if (op === "change" && wanted !== existing) {
    return invalid("a requirement cannot move to another capability");
  }
  if (wanted === undefined) return invalid("requirement has no capability");
  const state = capabilityState(wanted, ctx);
  if (state === "missing") return invalid(`capability ${wanted} does not exist`);
  if (state === "removed") return invalid(`capability ${wanted} is removed by this change`);
  return ok(undefined);
}

function decodeContent(w: DeltaWrite, kind: DocKind): Checked<WrittenContent | NoContent> {
  return w.op === "remove" ? ok(withoutContent(kind)) : decodeWritten(kind, w.content);
}

/** Runs every `invalid-op` check of a delta write; writes nothing. */
export function checkWrite(w: DeltaWrite, ctx: WriteContext): Checked<CheckedWrite> {
  const target = targetOf(w, ctx);
  if (!target.ok) return target;
  const { kind, ...place } = target.value;
  const tagged = decodeContent(w, kind);
  if (!tagged.ok) return tagged;
  if (w.op === "add" && SINGLETONS.has(kind) && hasSingleton(kind, ctx)) {
    return invalid(`the project already has a ${kind}`);
  }
  if (kind === "requirement") {
    const checked = checkRequirement(w.op, target.value, tagged.value, ctx);
    if (!checked.ok) return checked;
  }
  return ok({
    ...place,
    ...tagged.value,
    op: w.op,
    itemId: w.op === "add" ? null : w.itemId,
  });
}
