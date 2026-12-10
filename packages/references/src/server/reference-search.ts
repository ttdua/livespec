import type { ProjectId, Tracer } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { Chip } from "../domain/chips.ts";
import { parseQuery } from "../domain/query.ts";
import type { Reference } from "../domain/reference.ts";
import type { ReferencesTables } from "../store/schema.ts";
import { clampLimit } from "./ranking.ts";
import {
  resolveChips,
  resolveChipsOf,
  resolveReference,
  resolveReferences,
  type Resolution,
} from "./resolve.ts";
import { searchItems, type SearchResult } from "./search.ts";

export type ReferenceSearch = {
  search(
    projectId: ProjectId,
    query: string,
    options?: { limit?: number },
  ): Promise<readonly SearchResult[]>;
  resolve(projectId: ProjectId, ref: Reference): Promise<Resolution>;
  resolveMany(projectId: ProjectId, refs: readonly Reference[]): Promise<readonly Resolution[]>;
  resolveText(
    projectId: ProjectId,
    text: string,
  ): Promise<readonly { chip: Chip; resolution: Resolution }[]>;
  resolveTexts(
    projectId: ProjectId,
    texts: readonly string[],
  ): Promise<readonly (readonly { chip: Chip; resolution: Resolution }[])[]>;
};

export function createReferenceSearch(deps: {
  db: Kysely<ReferencesTables>;
  tracer: Tracer;
}): ReferenceSearch {
  const { db, tracer } = deps;
  return {
    search: (projectId, query, options) => {
      const parsed = parseQuery(query);
      const kind = parsed.kind;
      const attributes = { "project.id": projectId, ...(kind && { "reference.kind": kind }) };
      return tracer.span(
        "references.search",
        () => searchItems(db, projectId, parsed, clampLimit(options?.limit)),
        attributes,
      );
    },
    resolve: (projectId, ref) =>
      tracer.span("references.resolve", () => resolveReference(db, projectId, ref), {
        "project.id": projectId,
        "reference.kind": ref.kind,
      }),
    resolveMany: (projectId, refs) =>
      tracer.span("references.resolve-many", () => resolveReferences(db, projectId, refs), {
        "project.id": projectId,
        "reference.count": refs.length,
      }),
    resolveText: (projectId, text) =>
      tracer.span("references.resolve", () => resolveChips(db, projectId, text), {
        "project.id": projectId,
      }),
    resolveTexts: (projectId, texts) =>
      tracer.span(
        "references.resolve-many",
        async (span) => {
          const out = await resolveChipsOf(db, projectId, texts);
          span.setAttribute("reference.count", out.flat().length);
          return out;
        },
        { "project.id": projectId },
      ),
  };
}
