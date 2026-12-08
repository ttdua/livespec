import {
  domainError,
  err,
  ok,
  type DocId,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import { decodeWrite } from "../domain/decode.ts";
import type {
  DeltaOp,
  DocItem,
  DocKind,
  RequirementContent,
  WriteContent,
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
  readonly kind: DocKind;
  /** `null` for an add: the id is assigned after the checks. */
  readonly itemId: DocId | null;
  readonly content: WriteContent<DocKind> | null;
  readonly living: DocItem | undefined;
  readonly own: DeltaOp | undefined;
};

type Checked<T> = Result<T, DomainError<"invalid-op">>;

const OPS: ReadonlySet<string> = new Set(["add", "change", "remove"]);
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
  if (!OPS.has(w.op)) return invalid(`unknown operation ${String(w.op)}`);
  if (w.op === "add") return ok({ kind: w.kind, living: undefined, own: undefined });
  const target = resolveTarget(w.itemId, ctx);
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
  const stored = t.own?.op === "add" ? t.own.content : t.living?.content;
  return (stored as RequirementContent | undefined)?.capabilityId;
}

function checkRequirement(
  op: DeltaWrite["op"],
  t: Target,
  content: WriteContent<DocKind> | null,
  ctx: WriteContext,
): Checked<void> {
  const existing = existingCapability(t);
  const wanted = (content as RequirementContent | null)?.capabilityId ?? existing;
  if (op === "change" && wanted !== existing) {
    return invalid("a requirement cannot move to another capability");
  }
  if (wanted === undefined) return invalid("requirement has no capability");
  const state = capabilityState(wanted, ctx);
  if (state === "missing") return invalid(`capability ${wanted} does not exist`);
  if (state === "removed") return invalid(`capability ${wanted} is removed by this change`);
  return ok(undefined);
}

function decodeContent(w: DeltaWrite, kind: DocKind): Checked<WriteContent<DocKind> | null> {
  return w.op === "remove" ? ok(null) : decodeWrite(kind, w.content);
}

/** Runs every `invalid-op` check of a delta write; writes nothing. */
export function checkWrite(w: DeltaWrite, ctx: WriteContext): Checked<CheckedWrite> {
  const target = targetOf(w, ctx);
  if (!target.ok) return target;
  const { kind } = target.value;
  const content = decodeContent(w, kind);
  if (!content.ok) return content;
  if (w.op === "add" && SINGLETONS.has(kind) && hasSingleton(kind, ctx)) {
    return invalid(`the project already has a ${kind}`);
  }
  if (kind === "requirement") {
    const checked = checkRequirement(w.op, target.value, content.value, ctx);
    if (!checked.ok) return checked;
  }
  return ok({
    ...target.value,
    op: w.op,
    itemId: w.op === "add" ? null : w.itemId,
    content: content.value,
  });
}
