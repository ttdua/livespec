import type { DomainEvent } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "@livespec/references/server";
import type { Kysely } from "kysely";
import type { Finding } from "../domain/finding.ts";
import { sqliteReviewRepository } from "../store/review-repository.ts";
import type { ReviewsTables } from "../store/schema.ts";

const locationOf = (f: Finding): string =>
  f.location.kind === "file"
    ? f.location.line === undefined
      ? f.location.path
      : `${f.location.path}:${f.location.line}`
    : f.location.ref;

const dispositionText = (f: Finding): string =>
  f.disposition === undefined ? "" : `${f.disposition.kind}: ${f.disposition.reason}`;

const upsert = (f: Finding, at: Date): IndexOp => ({
  op: "upsert",
  item: {
    kind: "finding",
    id: f.id,
    version: f.itemVersion,
    title: f.title,
    path: f.location.kind === "file" ? f.location.path : "",
    text: [locationOf(f), f.evidence, f.fix, dispositionText(f)].filter((s) => s !== "").join("\n"),
    state: f.disposition?.kind ?? "open",
    open: f.disposition === undefined,
    updatedAt: at,
  },
});

/** Every finding of the changed change, at its own stored version; one query. */
async function read(db: Kysely<ReviewsTables>, event: DomainEvent): Promise<readonly IndexOp[]> {
  if (event.type !== "reviews.changed") return [];
  const findings = await sqliteReviewRepository(db).findingsOfChange(event.payload.changeId);
  return findings.map((f) => upsert(f, event.occurredAt));
}

/** Makes findings referenceable: kind `finding`, text = location, evidence, fix, disposition. */
export const findingItemSource: ItemSource<ReviewsTables> = {
  name: "reviews",
  eventTypes: ["reviews.changed"],
  read,
};
