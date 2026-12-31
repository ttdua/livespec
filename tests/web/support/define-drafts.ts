import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import {
  ChangesToken,
  DurableDocsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

/**
 * Stores what an approval of the change's Define gate asks for: a document with problem and
 * scope, and a valid spec delta of one glossary term.
 */
export async function storeDefineDrafts(
  app: Scope,
  projectId: ProjectId,
  changeId: ChangeId,
): Promise<void> {
  const document = await app
    .resolve(ChangesToken)
    .writeDocument(changeId, { problem: "Bursts", scope: "api" }, "agent");
  if (!document.ok) throw new Error(document.error.code);
  const delta = await app.resolve(DurableDocsToken).writeDelta({
    projectId,
    changeId,
    op: "add",
    kind: "glossary-term",
    content: { term: "Throttle", definition: "What Throttle means." },
  });
  if (!delta.ok) throw new Error(delta.error.code);
}
