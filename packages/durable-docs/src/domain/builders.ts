import { idOf, type ChangeId, type DocId, type ProjectId } from "@livespec/contracts";
import type {
  DecisionContent,
  DeltaOp,
  DocItem,
  Scenario,
  StoredContent,
  DocKind,
} from "./records.ts";

let counter = 0;

function nextId(): DocId {
  counter += 1;
  return idOf("doc", `doc-${counter}`);
}

type Base = { id?: DocId; version?: number };

export function capability(
  o: Base & { name?: string; purpose?: string; paths?: readonly string[] } = {},
): DocItem {
  return {
    id: o.id ?? nextId(),
    kind: "capability",
    version: o.version ?? 1,
    content: { name: o.name ?? "rate-limit", purpose: o.purpose ?? "", paths: o.paths ?? [] },
  };
}

export function requirement(
  o: Base & {
    capabilityId: DocId;
    name?: string;
    text?: string;
    position?: number;
    scenarios?: readonly Scenario[];
  },
): DocItem {
  return {
    id: o.id ?? nextId(),
    kind: "requirement",
    version: o.version ?? 1,
    content: {
      capabilityId: o.capabilityId,
      name: o.name ?? "Per-IP cap",
      text: o.text ?? "The API SHALL cap requests.",
      position: o.position ?? 1,
      scenarios: o.scenarios ?? [
        // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
        { name: "Over cap", when: ["a client exceeds"], then: ["it is refused"] },
      ],
    },
  };
}

export function term(o: Base & { term?: string; definition?: string } = {}): DocItem {
  return {
    id: o.id ?? nextId(),
    kind: "glossary-term",
    version: o.version ?? 1,
    content: { term: o.term ?? "Change", definition: o.definition ?? "A unit of work." },
  };
}

export function decision(o: Base & Partial<DecisionContent> = {}): DocItem {
  return {
    id: o.id ?? nextId(),
    kind: "decision",
    version: o.version ?? 1,
    content: {
      number: o.number ?? 1,
      title: o.title ?? "Use SQLite",
      body: o.body ?? "Because.",
      status: o.status ?? "accepted",
      supersededBy: o.supersededBy ?? null,
    },
  };
}

/** A delta op with defaults; `seq` is the write order. */
export function deltaOp(o: {
  itemId: DocId;
  kind: DocKind;
  op: DeltaOp["op"];
  content?: StoredContent<DocKind> | null;
  seq?: number;
  baseVersion?: number | null;
  requirementBases?: DeltaOp["requirementBases"];
  changeId?: ChangeId;
  projectId?: ProjectId;
}): DeltaOp {
  return {
    changeId: o.changeId ?? idOf("change", "change-1"),
    projectId: o.projectId ?? idOf("project", "project-1"),
    itemId: o.itemId,
    kind: o.kind,
    op: o.op,
    baseVersion: o.baseVersion ?? (o.op === "add" ? null : 1),
    content: o.content ?? null,
    requirementBases: o.requirementBases ?? null,
    seq: o.seq ?? 1,
  };
}
