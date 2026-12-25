import {
  ok,
  type Async,
  type ForgeErrorCode,
  type ForgePort,
  type Logger,
  type ProjectId,
} from "@livespec/contracts";
import type { ProjectForge } from "@livespec/mcp";
import type { ForgeItemRef } from "@livespec/references";
import { errorName } from "@livespec/session-pool";

type Written = (item: ForgeItemRef) => void;

/** Reports the item of a write that succeeded, or whose outcome is unknown; answers `write`. */
async function onKnownNumber<T>(
  write: Async<T, ForgeErrorCode>,
  item: ForgeItemRef,
  written: Written,
): Async<T, ForgeErrorCode> {
  const answer = await write;
  if (answer.ok || answer.error.code === "unavailable") written(item);
  return answer;
}

/** Reports the item a successful write created; answers `write`. */
async function onCreated<T extends { readonly number: number }>(
  write: Async<T, ForgeErrorCode>,
  kind: ForgeItemRef["kind"],
  written: Written,
): Async<T, ForgeErrorCode> {
  const answer = await write;
  if (answer.ok) written({ kind, number: answer.value.number });
  return answer;
}

const issue = (number: number): ForgeItemRef => ({ kind: "issue", number });
const pullRequest = (number: number): ForgeItemRef => ({ kind: "pull-request", number });

/** `port` whose creates, edits, closes and merges report their item; other calls pass through. */
function watchedForge(port: ForgePort, written: Written): ForgePort {
  return {
    listRepositories: () => port.listRepositories(),
    listOpenIssues: (repo) => port.listOpenIssues(repo),
    searchIssues: (repo, text) => port.searchIssues(repo, text),
    listOpenItems: (repo) => port.listOpenItems(repo),
    searchItems: (repo, text) => port.searchItems(repo, text),
    getItems: (repo, numbers) => port.getItems(repo, numbers),
    getIssue: (repo, n) => port.getIssue(repo, n),
    createIssue: (repo, draft) => onCreated(port.createIssue(repo, draft), "issue", written),
    ensureLabel: (repo, label) => port.ensureLabel(repo, label),
    addLabels: (repo, n, labels) => port.addLabels(repo, n, labels),
    removeLabel: (repo, n, label) => port.removeLabel(repo, n, label),
    comment: (repo, n, body) => port.comment(repo, n, body),
    closeIssue: (repo, n) => onKnownNumber(port.closeIssue(repo, n), issue(n), written),
    createPullRequest: (repo, draft) =>
      onCreated(port.createPullRequest(repo, draft), "pull-request", written),
    updatePullRequest: (repo, n, patch) =>
      onKnownNumber(port.updatePullRequest(repo, n, patch), pullRequest(n), written),
    getPullRequest: (repo, n) => port.getPullRequest(repo, n),
    closePullRequest: (repo, n) =>
      onKnownNumber(port.closePullRequest(repo, n), pullRequest(n), written),
    getChecks: (repo, n) => port.getChecks(repo, n),
    squashMerge: (repo, n, opts) =>
      onKnownNumber(port.squashMerge(repo, n, opts), pullRequest(n), written),
    deleteBranch: (repo, branch) => port.deleteBranch(repo, branch),
  };
}

/**
 * The project forge whose writes of issues and pull requests are reported to `written`: after a
 * successful create, edit, close or merge, and after a call on a known number that failed with
 * `unavailable`. Every call answers what `inner` answers; when `written` throws, `logger` gets a
 * warning with the project id and the error name.
 */
export function watchedProjectForge(
  inner: ProjectForge,
  written: (projectId: ProjectId, item: ForgeItemRef) => void,
  logger: Pick<Logger, "warn">,
): ProjectForge {
  const report = (projectId: ProjectId, item: ForgeItemRef) => {
    Promise.try(written, projectId, item).catch((error: unknown) => {
      logger.warn("forge item write report failed", { projectId, errorName: errorName(error) });
    });
  };
  return {
    async forProject(projectId) {
      const found = await inner.forProject(projectId);
      if (!found.ok) return found;
      const { forge, repo } = found.value;
      return ok({ forge: watchedForge(forge, (item) => report(projectId, item)), repo });
    },
  };
}
