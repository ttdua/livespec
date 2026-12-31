import type { ChangesService } from "@livespec/changes";
import type { ChangeId, RequestId } from "@livespec/contracts";
import type { DurableDocs } from "@livespec/durable-docs";
import type { RequestsService, RequestView } from "@livespec/requests";
import { itemVersion } from "#lib/features/dialogs/domain.ts";
import { requestVersion } from "#lib/features/requests/domain.ts";
import { readStable } from "#lib/features/requests/server/stable-read.ts";
import { digestOf } from "#lib/server/digest.ts";
import { gateView } from "../domain/gate-view.ts";
import type { DefineGateView } from "../domain/types.ts";

export type DefineGateService = Readonly<{
  /** The content of a Define gate; `undefined` for an unknown request and one of another kind. */
  view(id: RequestId): Promise<DefineGateView | undefined>;
}>;

export type DefineGateDeps = Readonly<{
  requests: Pick<RequestsService, "get">;
  changes: Pick<ChangesService, "get" | "document">;
  docs: Pick<DurableDocs, "living" | "draft">;
  /** The ids under which the drafts of a change are cited as evidence. */
  draftIds: (changeId: ChangeId) => readonly string[];
}>;

/** @throws when the change of the gate is gone. */
async function read(deps: DefineGateDeps, { projectId }: RequestView, changeId: ChangeId) {
  const change = await deps.changes.get(changeId);
  if (!change.ok) throw new Error(`change ${changeId} of a Define gate: ${change.error.code}`);
  return {
    change: change.value,
    document: await deps.changes.document(changeId),
    draft: await deps.docs.draft(projectId, changeId),
    living: await deps.docs.living(projectId),
    draftIds: deps.draftIds(changeId),
  };
}

async function viewOf(deps: DefineGateDeps, first: RequestView, changeId: ChangeId) {
  let request = first;
  const version = async (): Promise<string> => {
    const found = await deps.requests.get(first.id);
    if (!found.ok) throw new Error(`request ${first.id}: ${found.error.code}`);
    request = found.value;
    return request.contentVersion;
  };
  const { contentVersion, value } = await readStable(version, () => read(deps, first, changeId));
  return gateView(
    { request, ...value },
    { version: itemVersion(requestVersion(request, digestOf)), contentVersion },
  );
}

export const createDefineGate = (deps: DefineGateDeps): DefineGateService => ({
  async view(id) {
    const found = await deps.requests.get(id);
    if (!found.ok) return undefined;
    const { kind, subject } = found.value;
    if (kind !== "define-gate" || subject.kind !== "change") return undefined;
    return viewOf(deps, found.value, subject.changeId);
  },
});
