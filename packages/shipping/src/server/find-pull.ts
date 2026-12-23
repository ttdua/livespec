import { ok, type Async, type ForgeErrorCode, type PullRequest } from "@livespec/contracts";
import type { ForgeTarget } from "./ports.ts";

/**
 * The open pull request whose head is `branch`. Those titled `title` are read first, then the
 * others in number order.
 */
export async function findPull(
  target: ForgeTarget,
  branch: string,
  title: string,
): Async<PullRequest | undefined, ForgeErrorCode> {
  const { forge, repo } = target;
  const items = await forge.listOpenItems(repo);
  if (!items.ok) return items;
  const candidates = items.value
    .filter((item) => item.kind === "pull-request")
    .toSorted(
      (a, b) => Number(b.title === title) - Number(a.title === title) || a.number - b.number,
    );
  for (const { number } of candidates) {
    const pr = await forge.getPullRequest(repo, number);
    if (!pr.ok) return pr;
    if (pr.value.head === branch && pr.value.state === "open") return pr;
  }
  return ok(undefined);
}
