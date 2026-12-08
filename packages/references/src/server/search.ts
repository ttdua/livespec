import type { ProjectId } from "@livespec/contracts";
import type { Kysely } from "kysely";
import { formatReference } from "../domain/reference.ts";
import { parseQuery } from "../domain/query.ts";
import type { ReferencesTables } from "../store/schema.ts";
import { textMatches, titlesOf, type TitleRow } from "../store/search-queries.ts";
import type { ReferenceKind } from "../domain/kinds.ts";
import { bestTier, classifyTitle, compareResults, type Ranked } from "./ranking.ts";

export type SearchResult = Readonly<{
  kind: ReferenceKind;
  id: string;
  version: number;
  title: string;
  path: string;
  state: string;
  open: boolean;
  reference: string;
}>;

type Candidate = Ranked & Readonly<{ row: TitleRow }>;

function toResult(row: TitleRow): SearchResult {
  return {
    kind: row.kind,
    id: row.id,
    version: row.version,
    title: row.title,
    path: row.path,
    state: row.state,
    open: row.open,
    reference: formatReference({ kind: row.kind, id: row.id, version: row.version }),
  };
}

export async function searchItems(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  raw: string,
  limit: number,
): Promise<readonly SearchResult[]> {
  const query = parseQuery(raw);
  const rows = await titlesOf(db, projectId, query.kind);
  const inText = await textMatches(db, projectId, query.kind, query.term);
  const candidates: Candidate[] = [];
  for (const row of rows) {
    const tier = bestTier(classifyTitle(query, row.title, row.path), inText.has(row.rowId));
    if (tier === undefined) continue;
    candidates.push({ tier, open: row.open, updatedAt: row.updatedAt, title: row.title, row });
  }
  return candidates
    .sort(compareResults)
    .slice(0, limit)
    .map((c) => toResult(c.row));
}
