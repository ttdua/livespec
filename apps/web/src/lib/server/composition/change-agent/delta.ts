import { checkAuthoringInUnit, sqliteChangeRepositories } from "@livespec/changes";
import {
  domainError,
  err,
  ok,
  parseId,
  type DocId,
  type DomainError,
  type Logger,
  type Result,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import type { Resolver } from "@livespec/di";
import { writeDeltaInUnit, type DeltaWrite } from "@livespec/durable-docs";
import { parseDocumentReferenceId } from "@livespec/durable-docs/references";
import type { ChangeCaller, ChangeDrafts, DeltaOperationArg, DeltaOutcome } from "@livespec/mcp";
import { formatReference } from "@livespec/references";
import { transact } from "@livespec/store";
import { boundGatesOf } from "../change-units.ts";
import { requestUnitDepsOf } from "../request-unit-deps.ts";
import type { AppUnit } from "../shapings-adapters.ts";
import {
  ChangesToken,
  ClockToken,
  DurableDocsToken,
  EventBusToken,
  IdGeneratorToken,
  LoggerToken,
  SpecConcurrencyToken,
  StoreToken,
} from "../tokens.ts";
import { changeDocumentReference, specDeltaReference } from "./draft-references.ts";

/** A document item id is also written as `<type>:<itemId>`, as search answers it. */
const bareItemId = (written: string): string =>
  parseDocumentReferenceId(written)?.itemId ?? written;

/** The content of an operation with the item ids it names made bare. */
function contentOf(op: Exclude<DeltaOperationArg, { op: "remove" }>): unknown {
  if (op.kind === "requirement") {
    return { ...op.content, capabilityId: bareItemId(op.content.capabilityId) };
  }
  if (op.kind === "decision" && op.content.supersededBy !== null) {
    return { ...op.content, supersededBy: bareItemId(op.content.supersededBy) };
  }
  return op.content;
}

function itemIdOf(written: string): Result<DocId, DomainError<"invalid-op">> {
  const parsed = parseId("doc", bareItemId(written));
  return parsed.ok ? parsed : err(domainError("invalid-op", "the item id is not valid"));
}

type Target = Pick<DeltaWrite, "projectId" | "changeId">;

function writeOf(target: Target, op: DeltaOperationArg) {
  if (op.op === "add") {
    return ok<DeltaWrite>({ ...target, op: "add", kind: op.kind, content: contentOf(op) });
  }
  const id = itemIdOf(op.item);
  if (!id.ok) return id;
  if (op.op === "remove") return ok<DeltaWrite>({ ...target, op: "remove", itemId: id.value });
  return ok<DeltaWrite>({
    ...target,
    op: "change",
    itemId: id.value,
    kind: op.kind,
    content: contentOf(op),
  });
}

/** Logs each refused operation by ids and code; the item id only when it is a valid one. */
function logRefusals(
  logger: Logger,
  { projectId, changeId }: ChangeCaller,
  ops: readonly DeltaOperationArg[],
  { refused }: DeltaOutcome,
): void {
  for (const { index, code } of refused) {
    const op = ops[index];
    const id = op === undefined || op.op === "add" ? undefined : itemIdOf(op.item);
    const itemId = id?.ok === true ? { itemId: id.value } : {};
    logger.info("delta write refused", { projectId, changeId, ...itemId, code });
  }
}

/**
 * Checks the authoring rule once, then applies the operations in order, all in one transaction of
 * the app store; publishes the unit's events and logs the refused operations after commit.
 */
async function applyOperations(r: Resolver, by: ChangeCaller, ops: readonly DeltaOperationArg[]) {
  const clock = r.resolve(ClockToken);
  const docs = {
    clock,
    ids: r.resolve(IdGeneratorToken),
    concurrency: r.resolve(SpecConcurrencyToken),
  };
  const requests = requestUnitDepsOf(r);
  const { value, events } = await transact(r.resolve(StoreToken), clock, async (unit: AppUnit) => {
    const change = await checkAuthoringInUnit(
      { repos: sqliteChangeRepositories },
      unit,
      boundGatesOf(requests, unit),
      by.changeId,
    );
    if (!change.ok) return change;
    const target = { projectId: change.value.projectId, changeId: change.value.id };
    const outcome: DeltaOutcome = { applied: [], refused: [] };
    for (const [index, op] of ops.entries()) {
      const write = writeOf(target, op);
      const written = write.ok ? await writeDeltaInUnit(docs, unit, write.value) : write;
      if (written.ok) outcome.applied.push({ index, item: written.value.itemId });
      else {
        const { code, message } = written.error;
        outcome.refused.push({ index, code, message });
      }
    }
    return ok(outcome);
  });
  const logger = r.resolve(LoggerToken);
  await publishAfterCommit(r.resolve(EventBusToken), events, logger);
  if (value.ok) logRefusals(logger, by, ops, value.value);
  return value;
}

/**
 * Writes of a change's document and spec delta through the changes and durable docs services;
 * each service resolves at the call.
 */
export function changeDraftsOf(r: Resolver): ChangeDrafts {
  return {
    writeDocument: async (by, fields) => {
      const written = await r.resolve(ChangesToken).writeDocument(by.changeId, fields, "agent");
      if (!written.ok) return written;
      const reference = changeDocumentReference(by.changeId, written.value.version);
      return ok({ reference: formatReference(reference) });
    },
    editDelta: async (by, ops) => {
      const edited = await applyOperations(r, by, ops);
      if (!edited.ok) return edited;
      const draft = await r.resolve(DurableDocsToken).draft(by.projectId, by.changeId);
      if (draft === undefined) return edited;
      const reference = formatReference(specDeltaReference(by.changeId, draft.revision));
      return ok({ ...edited.value, reference });
    },
  };
}
