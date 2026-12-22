import { withoutContent } from "../../src/domain/content.ts";
import { idOf, type ChangeId, type DocId, type ProjectId } from "@livespec/contracts";
import type {
  DecisionContent,
  DeltaOp,
  ItemByKind,
  Scenario,
  StoredTagged,
  DocKind,
} from "../../src/domain/records.ts";

let counter = 0;

function nextId(): DocId {
  counter += 1;
  return idOf("doc", `doc-${counter}`);
}

type Base = { id?: DocId; version?: number };

export function capability(
  o: Base & { name?: string; purpose?: string; paths?: readonly string[] } = {},
): ItemByKind["capability"] {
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
): ItemByKind["requirement"] {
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

export function term(
  o: Base & { term?: string; definition?: string } = {},
): ItemByKind["glossary-term"] {
  return {
    id: o.id ?? nextId(),
    kind: "glossary-term",
    version: o.version ?? 1,
    content: { term: o.term ?? "Change", definition: o.definition ?? "A unit of work." },
  };
}

export function decision(o: Base & Partial<DecisionContent> = {}): ItemByKind["decision"] {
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

type OpFields = {
  itemId: DocId;
  op: DeltaOp["op"];
  seq?: number;
  baseVersion?: number | null;
  requirementBases?: DeltaOp["requirementBases"];
  changeId?: ChangeId;
  projectId?: ProjectId;
};

/** A kind with its content (correlated per kind), or a kind without content. */
type OpContent =
  | StoredTagged
  | { [K in DocKind]: { readonly kind: K; readonly content?: null } }[DocKind];

function hasContent(t: OpContent): t is StoredTagged {
  return t.content !== undefined && t.content !== null;
}

/** A delta op with defaults; `seq` is the write order. */
export function deltaOp(o: OpFields & OpContent): DeltaOp {
  const { itemId, op, seq, baseVersion, requirementBases, changeId, projectId, ...tagged } = o;
  const base = {
    changeId: changeId ?? idOf("change", "change-1"),
    projectId: projectId ?? idOf("project", "project-1"),
    itemId,
    op,
    baseVersion: baseVersion ?? (op === "add" ? null : 1),
    requirementBases: requirementBases ?? null,
    seq: seq ?? 1,
  };
  return { ...base, ...(hasContent(tagged) ? tagged : withoutContent(tagged.kind)) };
}
