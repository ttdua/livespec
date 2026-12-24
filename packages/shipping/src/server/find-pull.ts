import {
  ok,
  type Async,
  type DomainError,
  type ForgeErrorCode,
  type PullRequest,
} from "@livespec/contracts";
import { changeBranch } from "../domain/branch.ts";
import { isGone } from "./is-gone.ts";
import type { ForgeTarget } from "./ports.ts";

/**
 * The head branch that the failed read of a merged pull request names when the forge does not show
 * the merged head; `undefined` for every other failure.
 */
export function unreadableMerge({
  code,
  details,
}: DomainError<string>): Readonly<{ head: string; isFork: boolean }> | undefined {
  const head = details?.["head"];
  if (code !== "unavailable" || typeof head !== "string" || head === "") return undefined;
  return { head, isFork: details?.["fromFork"] === true };
}

/** Whether `pr` is open from the branch `branch` of the repository itself, not of a fork. */
const isOpenFrom = (pr: PullRequest, branch: string): boolean =>
  pr.state === "open" && pr.head === branch && !pr.fromFork;

/**
 * The open pull request whose head is `branch`, one into the integration branch before one into
 * another. Those titled `title` are read first, then the others in number order. A fork's is not one.
 */
export async function findPull(
  target: ForgeTarget,
  branch: string,
  title: string,
): Async<PullRequest | undefined, ForgeErrorCode> {
  const { forge, repo, base } = target;
  const items = await forge.listOpenItems(repo);
  if (!items.ok) return items;
  const candidates = items.value
    .filter((item) => item.kind === "pull-request")
    .toSorted(
      (a, b) => Number(b.title === title) - Number(a.title === title) || a.number - b.number,
    );
  let intoOtherBase: PullRequest | undefined;
  for (const { number } of candidates) {
    const pr = await forge.getPullRequest(repo, number);
    if (!pr.ok) return pr;
    if (!isOpenFrom(pr.value, branch)) continue;
    if (pr.value.base === base) return pr;
    intoOtherBase ??= pr.value;
  }
  return ok(intoOtherBase);
}

/**
 * Every open pull request whose head is `branch`, whatever its base, in number order. One that is
 * gone or merged since the list was read is left out, as is a fork's. A `not-found` of one is that
 * of the whole read when the forge does not list the open items any more, since the access may be
 * lost.
 */
export async function findPulls(
  { forge, repo }: ForgeTarget,
  branch: string,
): Async<readonly PullRequest[], ForgeErrorCode> {
  const items = await forge.listOpenItems(repo);
  if (!items.ok) return items;
  const found: PullRequest[] = [];
  let isAnyGone = false;
  for (const { number, kind } of items.value.toSorted((a, b) => a.number - b.number)) {
    if (kind !== "pull-request") continue;
    const pr = await forge.getPullRequest(repo, number);
    if (pr.ok && isOpenFrom(pr.value, branch)) found.push(pr.value);
    if (pr.ok || unreadableMerge(pr.error) !== undefined) continue;
    if (pr.error.code !== "not-found") return pr;
    isAnyGone = true;
  }
  if (!isAnyGone) return ok(found);
  const listed = await forge.listOpenItems(repo);
  return listed.ok ? ok(found) : listed;
}

/**
 * Whether the failed read of a merged pull request says that it is not one of `branch`: its merged
 * head is unreadable, and its details name another branch or a fork.
 */
function isOfOtherBranch(error: DomainError<ForgeErrorCode>, branch: string): boolean {
  const merge = unreadableMerge(error);
  return merge !== undefined && (merge.head !== branch || merge.isFork);
}

/**
 * The newest pull request of the branch of `changeName` that was merged into the integration branch
 * with `headSha` as its head; a fork's is not one. Reads what the forge finds for the change name,
 * so one its search does not show yet is missed. One that cannot be read is left out only when it is
 * gone or known to be of another branch or a fork.
 */
export async function findMergedPull(
  target: ForgeTarget,
  changeName: string,
  headSha: string,
): Async<PullRequest | undefined, ForgeErrorCode> {
  const { forge, repo, base } = target;
  const items = await forge.searchItems(repo, changeName);
  if (!items.ok) return items;
  const branch = changeBranch(changeName);
  const candidates = items.value
    .filter((item) => item.kind === "pull-request" && item.state === "merged")
    .toSorted((a, b) => b.number - a.number);
  for (const { number } of candidates) {
    const pr = await forge.getPullRequest(repo, number);
    if (!pr.ok) {
      if (isOfOtherBranch(pr.error, branch) || (await isGone(target, pr))) continue;
      return pr;
    }
    const { head, fromFork } = pr.value;
    const isOwn = head === branch && !fromFork && pr.value.headSha === headSha;
    if (isOwn && pr.value.base === base) return pr;
  }
  return ok(undefined);
}
