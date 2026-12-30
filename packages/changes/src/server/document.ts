import { ok, type ChangeId, type Span } from "@livespec/contracts";
import type { Actor, ChangeDocument, ChangeDocumentFields } from "../domain/change.ts";
import { decideWriteDocument } from "../domain/document.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import { approvedNow } from "./in-unit.ts";
import { noFacts, refused, runCommand, type ChangeResult } from "./run-command.ts";

/** Reads the change, its document and the approval in the unit that stores the write. */
export async function writeDocument(
  deps: ChangesServiceDeps,
  span: Span,
  id: ChangeId,
  fields: ChangeDocumentFields,
  actor: Actor,
): Promise<ChangeResult<ChangeDocument>> {
  const ran = await runCommand<undefined, ChangeDocument>(deps, span, id, {
    actor,
    gather: noFacts,
    decide: async (change, _facts, { repo, gates, f }) => {
      const current = await repo.document(id);
      const gateApproved = await approvedNow(gates, change);
      const decision = decideWriteDocument(change, { current, fields, gateApproved }, f);
      if (!decision.ok) return refused(decision.error);
      const { document, changed, steps, events } = decision.value;
      return { ...(changed && { document }), steps, events, result: ok(document) };
    },
  });
  return ran.result;
}

export const document = (
  deps: ChangesServiceDeps,
  id: ChangeId,
): Promise<ChangeDocument | undefined> => readRepo(deps).document(id);
