import { ok, type Async, type ForgeErrorCode, type PullRequest } from "@livespec/contracts";
import type { ForgeTarget } from "./ports.ts";

/**
 * The open pull request whose head is `branch`, one into the integration branch before one into
 * another. Those titled `title` are read first, then the others in number order.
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
    if (pr.value.head !== branch || pr.value.state !== "open") continue;
    if (pr.value.base === base) return pr;
    intoOtherBase ??= pr.value;
  }
  return ok(intoOtherBase);
}

/**
 * Every open pull request whose head is `branch`, whatever its base, in number order. One that is
 * gone since the list was read is left out.
 */
export async function findPulls(
  { forge, repo }: ForgeTarget,
  branch: string,
): Async<readonly PullRequest[], ForgeErrorCode> {
  const items = await forge.listOpenItems(repo);
  if (!items.ok) return items;
  const found: PullRequest[] = [];
  for (const { number, kind } of items.value.toSorted((a, b) => a.number - b.number)) {
    if (kind !== "pull-request") continue;
    const pr = await forge.getPullRequest(repo, number);
    if (pr.ok && pr.value.head === branch && pr.value.state === "open") found.push(pr.value);
    if (!pr.ok && pr.error.code !== "not-found") return pr;
  }
  return ok(found);
}
