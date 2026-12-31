import {
  defineGateContentRefusal,
  type ChangeDocument,
  type DefineGateFacts,
} from "@livespec/changes";
import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { SpecDraft, ValidationIssue } from "@livespec/durable-docs";
import type { DefineGateConditions } from "@livespec/requests";

/** The reads behind the content of a Define gate. */
export type GateContentSources = {
  readonly documents: { document(id: ChangeId): Promise<ChangeDocument | undefined> };
  readonly docs: {
    draft(p: ProjectId, c: ChangeId): Promise<SpecDraft | undefined>;
    validate(p: ProjectId, c: ChangeId): Promise<readonly ValidationIssue[]>;
  };
};

export type GateContent = Pick<DefineGateFacts, "hasDelta" | "document" | "docIssues"> &
  Readonly<{ draft: SpecDraft | undefined }>;

/** The change document, the draft delta and the issues of the docs with that delta applied. */
export async function readGateContent(
  { documents, docs }: GateContentSources,
  projectId: ProjectId,
  id: ChangeId,
): Promise<GateContent> {
  const document = await documents.document(id);
  const draft = await docs.draft(projectId, id);
  const issues = await docs.validate(projectId, id);
  return {
    document,
    draft,
    hasDelta: draft !== undefined,
    docIssues: issues.map(({ message, itemId }) => ({ message, subject: itemId })),
  };
}

/** `DefineGateConditions` over the stored document and delta, as they are at the call. */
export function defineGateConditionsOf(sources: GateContentSources): DefineGateConditions {
  return {
    refusal: async ({ projectId, changeId }) =>
      defineGateContentRefusal(await readGateContent(sources, projectId, changeId)),
  };
}
