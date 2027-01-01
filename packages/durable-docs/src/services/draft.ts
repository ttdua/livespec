import type { ChangeId, ProjectId } from "@livespec/contracts";
import { applyDelta } from "../domain/apply-delta.ts";
import type { DocItem } from "../domain/records.ts";
import type { DocsTx } from "../ports.ts";
import type { SpecDraft } from "./durable-docs.ts";

/**
 * Living docs, or living docs with the change's delta applied. Ops whose target
 * was removed by another change are dropped (they show up as conflicts instead).
 */
export async function docsOf(tx: DocsTx, p: ProjectId, c?: ChangeId): Promise<readonly DocItem[]> {
  const living = await tx.living(p);
  if (c === undefined) return living;
  const ids = new Set(living.map((i) => i.id));
  const ops = (await tx.ops(c)).filter((o) => o.op === "add" || ids.has(o.itemId));
  return applyDelta(living, ops);
}

export async function draftOf(
  tx: DocsTx,
  p: ProjectId,
  c: ChangeId,
): Promise<SpecDraft | undefined> {
  const ops = (await tx.ops(c)).filter((o) => o.projectId === p);
  if (ops.length === 0) return undefined;
  const revision = await tx.revision(c);
  if (revision === undefined) throw new Error(`corrupt delta of change ${c}: no revision`);
  return { ...revision, ops };
}
