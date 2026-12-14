import { parseId, type DocId, type ProjectId } from "@livespec/contracts";

const SEPARATOR = "~";

/** `<projectId>~<docId>`, split at the first `~`. */
export function formatSpecDialogId(projectId: ProjectId, docId: DocId): string {
  if (projectId.includes(SEPARATOR)) {
    throw new Error("a project id containing '~' cannot form a spec dialog id");
  }
  return `${projectId}${SEPARATOR}${docId}`;
}

export function parseSpecDialogId(id: string): { projectId: ProjectId; docId: DocId } | null {
  const at = id.indexOf(SEPARATOR);
  if (at < 0) return null;
  const project = parseId("project", id.slice(0, at));
  const doc = parseId("doc", id.slice(at + 1));
  return project.ok && doc.ok ? { projectId: project.value, docId: doc.value } : null;
}
