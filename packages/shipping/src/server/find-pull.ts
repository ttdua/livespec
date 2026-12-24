import { ok, type Async, type ForgeErrorCode, type PullRequest } from "@livespec/contracts";
import { changeBranch } from "../domain/branch.ts";
import type { ForgeTarget } from "./ports.ts";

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
 * gone since the list was read is left out, as is a fork's. A `not-found` of one is that of the
 * whole read when the forge does not list the open items any more, since the access may be lost.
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
    if (pr.ok) continue;
    if (pr.error.code !== "not-found") return pr;
    isAnyGone = true;
  }
  if (!isAnyGone) return ok(found);
  const listed = await forge.listOpenItems(repo);
  return listed.ok ? ok(found) : listed;
}

/**
 * The newest pull request of the branch of `changeName` that was merged into the integration branch
 * with `headSha` as its head; a fork's is not one. Reads what the forge finds for the change name,
 * so one its search does not show yet is missed.
 */
export async function findMergedPull(
  { forge, repo, base }: ForgeTarget,
  changeName: string,
  headSha: string,
): Async<PullRequest | undefined, ForgeErrorCode> {
  const items = await forge.searchItems(repo, changeName);
  if (!items.ok) return items;
  const branch = changeBranch(changeName);
  const candidates = items.value
    .filter((item) => item.kind === "pull-request" && item.state === "merged")
    .toSorted((a, b) => b.number - a.number);
  for (const { number } of candidates) {
    const pr = await forge.getPullRequest(repo, number);
    if (!pr.ok && pr.error.code === "not-found") continue;
    if (!pr.ok) return pr;
    const { head, fromFork } = pr.value;
    const isOwn = head === branch && !fromFork && pr.value.headSha === headSha;
    if (isOwn && pr.value.base === base) return pr;
  }
  return ok(undefined);
}
