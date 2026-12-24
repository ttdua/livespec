import type { IndexedItem, IndexOp } from "@livespec/references/server";
import { assertNever } from "../domain/exhaustive.ts";
import type { ItemVersion, Scenario, VersionByKind } from "../domain/records.ts";
import { docItemTitle } from "../domain/title.ts";
import { documentReferenceId, type DocumentType } from "../references/index.ts";
import { scenarioReferenceId } from "./scenario-id.ts";

const PATH_SEPARATOR = " › ";

type RequirementInput = Readonly<{
  version: VersionByKind["requirement"];
  previous: ItemVersion | undefined;
  capabilityName: string;
}>;

/**
 * A version to index and the one before it. A requirement that is not removed
 * also needs the name of its capability.
 */
export type DocIndexInput =
  RequirementInput | Readonly<{ version: ItemVersion; previous: ItemVersion | undefined }>;

type DocumentVersion = Exclude<ItemVersion, { kind: "capability" | "requirement" }>;

type Shown = Pick<IndexedItem, "kind" | "id" | "title" | "path" | "text"> &
  Partial<Pick<IndexedItem, "state" | "open">>;

function upsert(of: ItemVersion, shown: Shown): IndexOp {
  return {
    op: "upsert",
    item: {
      state: "living",
      open: true,
      ...shown,
      version: of.version,
      updatedAt: of.createdAt,
    },
  };
}

/** Scenarios that are items: the first of each name, blank names left out. */
function indexedScenarios(of: ItemVersion | undefined): ReadonlyMap<string, Scenario> {
  const byName = new Map<string, Scenario>();
  if (of?.kind !== "requirement") return byName;
  for (const scenario of of.content.scenarios) {
    if (scenario.name.trim() !== "" && !byName.has(scenario.name)) {
      byName.set(scenario.name, scenario);
    }
  }
  return byName;
}

const removeScenario = (of: ItemVersion, name: string): IndexOp => ({
  op: "remove",
  kind: "scenario",
  id: scenarioReferenceId(of.itemId, name),
});

function requirementUpserts({ version, previous, capabilityName }: RequirementInput): IndexOp[] {
  const { name, text } = version.content;
  const scenarios = indexedScenarios(version);
  const own = upsert(version, {
    kind: "requirement",
    id: version.itemId,
    title: docItemTitle(version),
    path: capabilityName,
    text,
  });
  const upserts = [...scenarios.values()].map((scenario) =>
    upsert(version, {
      kind: "scenario",
      id: scenarioReferenceId(version.itemId, scenario.name),
      title: scenario.name,
      path: `${capabilityName}${PATH_SEPARATOR}${name}`,
      text: [...scenario.when, ...scenario.then].join("\n"),
    }),
  );
  const dropped = [...indexedScenarios(previous).keys()]
    .filter((old) => !scenarios.has(old))
    .map((old) => removeScenario(version, old));
  return [own, ...upserts, ...dropped];
}

function documentTypeOf(of: DocumentVersion): DocumentType {
  return of.kind === "glossary-term" ? "term" : of.kind;
}

function documentTextOf(of: DocumentVersion): string {
  switch (of.kind) {
    case "product":
    case "constraints":
      return of.content.text;
    case "decision":
      return of.content.body;
    case "glossary-term":
      return of.content.definition;
    default:
      return assertNever(of);
  }
}

function documentUpsert(of: DocumentVersion): IndexOp {
  const type = documentTypeOf(of);
  const status =
    of.kind === "decision"
      ? { state: of.content.status, open: of.content.status === "accepted" }
      : {};
  return upsert(of, {
    kind: "document",
    id: documentReferenceId(type, of.itemId),
    title: docItemTitle(of),
    path: type,
    text: documentTextOf(of),
    ...status,
  });
}

function removals(of: ItemVersion): IndexOp[] {
  switch (of.kind) {
    case "capability":
      return [{ op: "remove", kind: "capability", id: of.itemId }];
    case "requirement":
      return [
        { op: "remove", kind: "requirement", id: of.itemId },
        ...[...indexedScenarios(of).keys()].map((name) => removeScenario(of, name)),
      ];
    case "product":
    case "constraints":
    case "glossary-term":
    case "decision":
      return [
        { op: "remove", kind: "document", id: documentReferenceId(documentTypeOf(of), of.itemId) },
      ];
    default:
      return assertNever(of);
  }
}

/**
 * Index operations of one item version. Throws for a living requirement given
 * without its capability name.
 */
export function docIndexOps(input: DocIndexInput): readonly IndexOp[] {
  const { version } = input;
  if (version.removed) return removals(version);
  if ("capabilityName" in input) return requirementUpserts(input);
  switch (version.kind) {
    case "capability":
      return [
        upsert(version, {
          kind: "capability",
          id: version.itemId,
          title: docItemTitle(version),
          path: "",
          text: [version.content.purpose, ...version.content.paths].join("\n"),
        }),
      ];
    case "requirement":
      throw new Error(`requirement ${version.itemId} has no capability name`);
    case "product":
    case "constraints":
    case "glossary-term":
    case "decision":
      return [documentUpsert(version)];
    default:
      return assertNever(version);
  }
}
