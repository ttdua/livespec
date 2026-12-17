import type { ProjectRepo } from "@livespec/projects";
import type { ForgeItemKind } from "./views.ts";

/** The forge page of an issue or pull request, from the project's repository and the number only. */
export function forgeUrl(repo: ProjectRepo, kind: ForgeItemKind, number: number): string {
  const base = `https://${repo.host}/${repo.owner}/${repo.name}`;
  if (kind === "issue") return `${base}/issues/${number}`;
  return repo.forge === "github" ? `${base}/pull/${number}` : `${base}/pulls/${number}`;
}
