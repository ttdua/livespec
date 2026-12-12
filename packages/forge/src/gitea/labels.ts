import * as v from "valibot";
import {
  ok,
  type Async,
  type ForgeErrorCode,
  type ForgeLabel,
  type RepoRef,
} from "@livespec/contracts";
import type { GiteaHttp } from "./http.ts";
import { repoPath } from "./paths.ts";

type F<T> = Async<T, ForgeErrorCode>;

const GtRepoLabelSchema = v.object({ id: v.number(), name: v.string() });

const DEFAULT_COLOR = "#ededed";

/** `rrggbb` or `#rrggbb` as lower-case `#rrggbb`. */
export const labelColor = (color: string): string => `#${color.replace(/^#/, "").toLowerCase()}`;

const labelsPath = (repo: RepoRef): string => `${repoPath(repo)}/labels`;

/** Every repository label (fails at the page cap), name → lowest id. */
async function readLabelIds(http: GiteaHttp, op: string, repo: RepoRef): F<Map<string, number>> {
  const labels = await http.all(
    { op, method: "GET", path: labelsPath(repo) },
    { atCap: "fail", schema: v.array(GtRepoLabelSchema) },
  );
  if (!labels.ok) return labels;
  const ids = new Map<string, number>();
  for (const l of labels.value) {
    const known = ids.get(l.name);
    if (known === undefined || l.id < known) ids.set(l.name, l.id);
  }
  return ok(ids);
}

async function createLabel(
  http: GiteaHttp,
  op: string,
  repo: RepoRef,
  body: Record<string, string>,
): F<number> {
  const created = await http.request(
    {
      op,
      method: "POST",
      path: labelsPath(repo),
      body,
    },
    GtRepoLabelSchema,
  );
  return created.ok ? ok(created.value.body.id) : created;
}

/** Label ids in the given order; missing labels are created with the default color. */
export async function resolveLabels(
  http: GiteaHttp,
  op: string,
  repo: RepoRef,
  names: readonly string[],
): F<readonly number[]> {
  const ids = await readLabelIds(http, op, repo);
  if (!ids.ok) return ids;
  const resolved: number[] = [];
  for (const name of names) {
    let id = ids.value.get(name);
    if (id === undefined) {
      const created = await createLabel(http, op, repo, { name, color: DEFAULT_COLOR });
      if (!created.ok) return created;
      id = created.value;
      ids.value.set(name, id);
    }
    resolved.push(id);
  }
  return ok(resolved);
}

export async function ensureLabel(http: GiteaHttp, repo: RepoRef, label: ForgeLabel): F<void> {
  const ids = await readLabelIds(http, "ensureLabel", repo);
  if (!ids.ok) return ids;
  if (ids.value.has(label.name)) return ok(undefined);
  const body: Record<string, string> = { name: label.name, color: labelColor(label.color) };
  if (label.description !== undefined) body["description"] = label.description;
  const created = await createLabel(http, "ensureLabel", repo, body);
  return created.ok ? ok(undefined) : created;
}
