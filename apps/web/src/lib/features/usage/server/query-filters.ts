import { parseId, type ChangeId, type ProjectId } from "@livespec/contracts";

/** The valid project and change ids of a query argument; a malformed id is dropped. */
export function filterIds(arg: { projectId?: string | undefined; changeId?: string | undefined }): {
  projectId?: ProjectId;
  changeId?: ChangeId;
} {
  const project = arg.projectId === undefined ? undefined : parseId("project", arg.projectId);
  const change = arg.changeId === undefined ? undefined : parseId("change", arg.changeId);
  return {
    ...(project?.ok === true ? { projectId: project.value } : {}),
    ...(change?.ok === true ? { changeId: change.value } : {}),
  };
}
