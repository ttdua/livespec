import type { DocId, DomainEvent, ProjectId } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "@livespec/references/server";
import type { Kysely } from "kysely";
import { capabilityIdOf, capabilityNameOf } from "../domain/content.ts";
import type { ItemVersion, VersionByKind } from "../domain/records.ts";
import { docsReads } from "../store/docs-repository.ts";
import type { DocsDb } from "../store/schema.ts";
import { docIndexOps } from "./index-ops.ts";

type Reads = ReturnType<typeof docsReads>;

async function capabilityNameFor(
  docs: Reads,
  projectId: ProjectId,
  requirement: VersionByKind["requirement"],
): Promise<string> {
  const capability = await docs.history(projectId, requirement.content.capabilityId);
  const name = capabilityNameOf(capability.at(-1));
  if (name === undefined) {
    throw new Error(`requirement ${requirement.itemId} has no capability version`);
  }
  return name;
}

/** Operations that move every living requirement of a capability under `capabilityName`. */
async function renamedRequirementOps(
  docs: Reads,
  projectId: ProjectId,
  capabilityId: DocId,
  capabilityName: string,
): Promise<readonly IndexOp[]> {
  const living = await docs.living(projectId);
  const ids = living.filter((item) => capabilityIdOf(item) === capabilityId).map((item) => item.id);
  const versions = await docs.histories(projectId, ids);
  const latest = new Map<DocId, ItemVersion>(versions.map((v) => [v.itemId, v]));
  return [...latest.values()].flatMap((version) =>
    version.kind === "requirement"
      ? docIndexOps({ version, previous: undefined, capabilityName })
      : [],
  );
}

/** Index operations for the item version an event names, read from the state the unit has written so far. */
async function read(db: Kysely<DocsDb>, event: DomainEvent): Promise<readonly IndexOp[]> {
  if (event.type !== "doc.version-created") return [];
  const { projectId, payload } = event;
  const docs = docsReads(db);
  const versions = await docs.history(projectId, payload.docId);
  const version = versions.at(-1);
  if (version === undefined) return [];
  const previous = versions.at(-2);
  if (version.kind === "requirement" && !version.removed) {
    const capabilityName = await capabilityNameFor(docs, projectId, version);
    return docIndexOps({ version, previous, capabilityName });
  }
  const own = docIndexOps({ version, previous });
  if (version.kind !== "capability" || version.removed || previous === undefined) return own;
  const { name } = version.content;
  if (capabilityNameOf(previous) === name) return own;
  return [...own, ...(await renamedRequirementOps(docs, projectId, version.itemId, name))];
}

/** Makes living durable docs referenceable: capabilities, requirements, scenarios and documents. */
export const docItemSource: ItemSource<DocsDb> = {
  name: "durable-docs",
  eventTypes: ["doc.version-created"],
  read,
};
