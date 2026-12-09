import { domainError, err, type ProjectId } from "@livespec/contracts";

export const projectNotFound = (id: ProjectId) =>
  err(domainError("project-not-found", `project ${id} does not exist`));

export const serverNotFound = (name: string) =>
  err(domainError("server-not-found", `server ${name} is not in the library`));
