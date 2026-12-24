import * as v from "valibot";
import {
  ok,
  type Async,
  type ForgeErrorCode,
  type ForgeItem,
  type RepoRef,
} from "@livespec/contracts";
import { mapBounded } from "../services/pool.ts";
import type { GiteaHttp } from "./http.ts";
import { issuePath } from "./issues.ts";
import { GtIssueSchema, toItemSummary } from "./mapping.ts";
import { repoPath } from "./paths.ts";

type F<T> = Async<T, ForgeErrorCode>;

const REQUESTS_AT_ONCE = 5;

/** `undefined` when the request answers 404. */
async function readItem(http: GiteaHttp, repo: RepoRef, n: number): F<ForgeItem | undefined> {
  const answer = await http.request(
    { op: "getItems", method: "GET", path: issuePath(repo, n) },
    GtIssueSchema,
    { statuses: [404], schema: v.unknown() },
  );
  if (!answer.ok) return answer;
  if (answer.value.kind === "expected") return ok(undefined);
  const issue = answer.value.body;
  return ok({ ...toItemSummary(issue), body: issue.body ?? "" });
}

/**
 * Reads the distinct numbers, at most 5 at a time, and sends no further request once one failed.
 * A 404 is not a failure; it costs one read of the repository, which fails the call when the
 * repository itself is gone.
 */
export async function getItems(
  http: GiteaHttp,
  repo: RepoRef,
  numbers: readonly number[],
): F<readonly ForgeItem[]> {
  let failure: Awaited<F<never>> | undefined;
  const reads = await mapBounded([...new Set(numbers)], REQUESTS_AT_ONCE, async (n) => {
    if (failure !== undefined) return failure;
    const read = await readItem(http, repo, n);
    if (!read.ok) failure = read;
    return read;
  });
  if (failure !== undefined) return failure;
  const items: ForgeItem[] = [];
  let unknown = false;
  for (const read of reads) {
    if (!read.ok) return read;
    if (read.value === undefined) unknown = true;
    else items.push(read.value);
  }
  if (unknown) {
    const found = await http.request(
      { op: "getItems", method: "GET", path: repoPath(repo) },
      v.unknown(),
    );
    if (!found.ok) return found;
  }
  return ok(items);
}
