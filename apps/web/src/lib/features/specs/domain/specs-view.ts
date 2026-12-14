import type { DocId, ProjectId } from "@livespec/contracts";
import { compareCodePoints, type DocItem, type ItemByKind } from "@livespec/durable-docs";
import { formatSpecDialogId } from "./spec-dialog-id.ts";
import type { Badge, CapabilityRow, DecisionRow, SpecsView, TermRow, TextRow } from "./types.ts";

type Badges = ReadonlyMap<DocId, readonly Badge[]>;

function countLabel(count: number): string {
  return count === 1 ? "1 requirement" : `${count} requirements`;
}

function requirementCounts(living: readonly DocItem[]): Map<DocId, number> {
  const counts = new Map<DocId, number>();
  for (const item of living) {
    if (item.kind !== "requirement") continue;
    counts.set(item.content.capabilityId, (counts.get(item.content.capabilityId) ?? 0) + 1);
  }
  return counts;
}

function textRow(
  projectId: ProjectId,
  item: ItemByKind["product"] | ItemByKind["constraints"] | undefined,
  badges: Badges,
): TextRow | null {
  if (item === undefined) return null;
  return {
    id: formatSpecDialogId(projectId, item.id),
    firstLine: item.content.text.split("\n")[0] ?? "",
    badges: badges.get(item.id) ?? [],
  };
}

function capabilityRows(
  projectId: ProjectId,
  living: readonly DocItem[],
  badges: Badges,
): CapabilityRow[] {
  const counts = requirementCounts(living);
  return living
    .filter((item) => item.kind === "capability")
    .map((item) => {
      const requirementCount = counts.get(item.id) ?? 0;
      return {
        id: formatSpecDialogId(projectId, item.id),
        name: item.content.name,
        purpose: item.content.purpose,
        requirementCount,
        countLabel: countLabel(requirementCount),
        badges: badges.get(item.id) ?? [],
      };
    })
    .toSorted((a, b) => compareCodePoints(a.name, b.name));
}

function termRows(projectId: ProjectId, living: readonly DocItem[], badges: Badges): TermRow[] {
  return living
    .filter((item) => item.kind === "glossary-term")
    .map((item) => ({
      id: formatSpecDialogId(projectId, item.id),
      term: item.content.term,
      definition: item.content.definition,
      badges: badges.get(item.id) ?? [],
    }))
    .toSorted((a, b) => compareCodePoints(a.term, b.term));
}

function decisionRows(
  projectId: ProjectId,
  living: readonly DocItem[],
  badges: Badges,
): DecisionRow[] {
  const numbers = new Map<DocId, number>();
  for (const item of living)
    if (item.kind === "decision") numbers.set(item.id, item.content.number);
  return living
    .filter((item) => item.kind === "decision")
    .map((item) => ({
      id: formatSpecDialogId(projectId, item.id),
      number: item.content.number,
      title: item.content.title,
      status: item.content.status,
      successorNumber:
        item.content.supersededBy === null
          ? null
          : (numbers.get(item.content.supersededBy) ?? null),
      badges: badges.get(item.id) ?? [],
    }))
    .toSorted((a, b) => a.number - b.number);
}

export function buildSpecsView(
  projectId: ProjectId,
  living: readonly DocItem[],
  badges: Badges,
  version: string,
): SpecsView {
  return {
    projectId,
    version,
    capabilities: capabilityRows(projectId, living, badges),
    product: textRow(
      projectId,
      living.find((item) => item.kind === "product"),
      badges,
    ),
    constraints: textRow(
      projectId,
      living.find((item) => item.kind === "constraints"),
      badges,
    ),
    glossary: termRows(projectId, living, badges),
    decisions: decisionRows(projectId, living, badges),
  };
}
