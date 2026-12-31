import { idOf, type DocId } from "@livespec/contracts";
import type {
  CapabilityContent,
  DecisionContent,
  DeltaOp,
  DeltaOpName,
  DocItem,
  GlossaryTermContent,
  RequirementContent,
  Scenario,
  TextDocContent,
} from "@livespec/durable-docs";

export const docId = (name: string): DocId => idOf("doc", name);

const stored = (id: string) => ({ id: docId(id), version: 1 });

/** Living items by kind. */
export const items = {
  capability: (id: string, content: CapabilityContent): DocItem => ({
    ...stored(id),
    kind: "capability",
    content,
  }),
  requirement: (id: string, content: RequirementContent): DocItem => ({
    ...stored(id),
    kind: "requirement",
    content,
  }),
  product: (id: string, content: TextDocContent): DocItem => ({
    ...stored(id),
    kind: "product",
    content,
  }),
  constraints: (id: string, content: TextDocContent): DocItem => ({
    ...stored(id),
    kind: "constraints",
    content,
  }),
  term: (id: string, content: GlossaryTermContent): DocItem => ({
    ...stored(id),
    kind: "glossary-term",
    content,
  }),
  decision: (id: string, content: DecisionContent): DocItem => ({
    ...stored(id),
    kind: "decision",
    content,
  }),
};

let seq = 0;

const operation = (id: string, name: DeltaOpName) => ({
  changeId: idOf("change", "c"),
  projectId: idOf("project", "p"),
  itemId: docId(id),
  op: name,
  baseVersion: name === "add" ? null : 1,
  requirementBases: null,
  seq: (seq += 1),
});

/** Delta operations by kind of their item. */
export const ops = {
  capability: (id: string, name: DeltaOpName, content: CapabilityContent | null): DeltaOp => ({
    ...operation(id, name),
    kind: "capability",
    content,
  }),
  requirement: (id: string, name: DeltaOpName, content: RequirementContent | null): DeltaOp => ({
    ...operation(id, name),
    kind: "requirement",
    content,
  }),
  product: (id: string, name: DeltaOpName, content: TextDocContent | null): DeltaOp => ({
    ...operation(id, name),
    kind: "product",
    content,
  }),
  constraints: (id: string, name: DeltaOpName, content: TextDocContent | null): DeltaOp => ({
    ...operation(id, name),
    kind: "constraints",
    content,
  }),
  term: (id: string, name: DeltaOpName, content: GlossaryTermContent | null): DeltaOp => ({
    ...operation(id, name),
    kind: "glossary-term",
    content,
  }),
  decision: (id: string, name: DeltaOpName, content: DecisionContent | null): DeltaOp => ({
    ...operation(id, name),
    kind: "decision",
    content,
  }),
};

export const scenario = (name: string, when: string[], then: string[]): Scenario =>
  // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
  ({ name, when, then });

export const capability = (name: string, purpose = "Caps.", paths: string[] = []) => ({
  name,
  purpose,
  paths,
});

export const requirement = (
  cap: string,
  name: string,
  position: number,
  text = `${name} SHALL hold.`,
  scenarios: Scenario[] = [],
) => ({ capabilityId: docId(cap), name, text, position, scenarios });
