import { traced } from "@livespec/contracts/app";
import {
  domainError,
  err,
  type Async,
  type ForgeErrorCode,
  type ForgePort,
  type RepoRef,
} from "@livespec/contracts";
import { deleteBranch } from "./branches.ts";
import { getChecks } from "./checks.ts";
import { createGiteaHttp, type GiteaForgeOptions } from "./http.ts";
import * as issues from "./issues.ts";
import * as items from "./items.ts";
import * as labels from "./labels.ts";
import * as pulls from "./pulls.ts";

/** The ForgePort of one Gitea connection. */
export function createGiteaForge(opts: GiteaForgeOptions): ForgePort {
  const http = createGiteaHttp(opts);
  const { host } = opts.connection;
  const { marker } = opts;

  /**
   * One span per operation. The mappers trust their input, so a throw on an
   * unexpected JSON shape becomes `unavailable` here.
   */
  const run = <T>(
    op: string,
    repo: RepoRef | undefined,
    fn: () => Async<T, ForgeErrorCode>,
  ): Async<T, ForgeErrorCode> =>
    traced(
      opts.tracer,
      `forge.gitea.${op}`,
      repo === undefined
        ? { "forge.host": host }
        : { "forge.host": host, "forge.repo": `${repo.owner}/${repo.name}` },
      async () => {
        try {
          return await fn();
        } catch {
          return err(domainError("unavailable", `Gitea ${op} answered an unexpected shape`));
        }
      },
    );

  return {
    listRepositories: () =>
      run("listRepositories", undefined, () => issues.listRepositories(http, host)),
    listOpenIssues: (repo) => run("listOpenIssues", repo, () => issues.listOpenIssues(http, repo)),
    searchIssues: (repo, text) =>
      run("searchIssues", repo, () => issues.searchIssues(http, repo, text)),
    listOpenItems: (repo) => run("listOpenItems", repo, () => issues.listOpenItems(http, repo)),
    searchItems: (repo, text) =>
      run("searchItems", repo, () => issues.searchItems(http, repo, text)),
    getItems: (repo, numbers) => run("getItems", repo, () => items.getItems(http, repo, numbers)),
    getIssue: (repo, n) => run("getIssue", repo, () => issues.getIssue(http, repo, n)),
    createIssue: (repo, issue) =>
      run("createIssue", repo, () => issues.createIssue(http, marker, repo, issue)),
    ensureLabel: (repo, label) =>
      run("ensureLabel", repo, () => labels.ensureLabel(http, repo, label)),
    addLabels: (repo, n, names) =>
      run("addLabels", repo, () => issues.addLabels(http, repo, n, names)),
    removeLabel: (repo, n, label) =>
      run("removeLabel", repo, () => issues.removeLabel(http, repo, n, label)),
    comment: (repo, n, body) =>
      run("comment", repo, () => issues.comment(http, marker, repo, n, body)),
    closeIssue: (repo, n) => run("closeIssue", repo, () => issues.closeIssue(http, repo, n)),
    createPullRequest: (repo, pr) =>
      run("createPullRequest", repo, () => pulls.createPullRequest(http, marker, repo, pr)),
    updatePullRequest: (repo, n, patch) =>
      run("updatePullRequest", repo, () => pulls.updatePullRequest(http, marker, repo, n, patch)),
    getPullRequest: (repo, n) =>
      run("getPullRequest", repo, () => pulls.getPullRequest(http, repo, n)),
    closePullRequest: (repo, n) =>
      run("closePullRequest", repo, () => pulls.closePullRequest(http, repo, n)),
    getChecks: (repo, n) => run("getChecks", repo, () => getChecks(http, repo, n)),
    squashMerge: (repo, n, o) =>
      run("squashMerge", repo, () => pulls.squashMerge(http, repo, n, o)),
    deleteBranch: (repo, branch) =>
      run("deleteBranch", repo, () => deleteBranch(http, repo, branch)),
  };
}
