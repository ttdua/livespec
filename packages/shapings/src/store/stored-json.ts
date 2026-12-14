import { isOneOf, isRecord, parseId, PRIORITIES, type ChangeId } from "@livespec/contracts";
import type {
  Amendment,
  Brief,
  Evidence,
  ProposedChange,
  ShapingOutcome,
} from "../domain/shaping.ts";

/** Parsers of the JSON columns; any defect means the stored data is corrupt. */
type Rec = Readonly<Record<string, unknown>>;

export function corrupt(owner: string, what: string): never {
  throw new Error(`corrupt ${what} for ${owner}`);
}

function record(v: unknown, owner: string, what: string): Rec {
  return isRecord(v) ? v : corrupt(owner, what);
}

function text(o: Rec, key: string, owner: string): string {
  const v = o[key];
  return typeof v === "string" ? v : corrupt(owner, key);
}

function int(o: Rec, key: string, owner: string): number {
  const v = o[key];
  return typeof v === "number" && Number.isInteger(v) ? v : corrupt(owner, key);
}

function list(o: Rec, key: string, owner: string): readonly unknown[] {
  const v = o[key];
  return Array.isArray(v) ? v : corrupt(owner, key);
}

function strings(o: Rec, key: string, owner: string): readonly string[] {
  return list(o, key, owner).map((s) => (typeof s === "string" ? s : corrupt(owner, key)));
}

function ints(o: Rec, key: string, owner: string): readonly number[] {
  return list(o, key, owner).map((n) =>
    typeof n === "number" && Number.isInteger(n) ? n : corrupt(owner, key),
  );
}

function changeId(raw: string, owner: string): ChangeId {
  const parsed = parseId("change", raw);
  return parsed.ok ? parsed.value : corrupt(owner, "change id");
}

function json(textValue: string, owner: string, what: string): unknown {
  try {
    return JSON.parse(textValue);
  } catch {
    return corrupt(owner, what);
  }
}

function dependency(raw: unknown, owner: string): ProposedChange["dependsOn"][number] {
  const o = record(raw, owner, "brief dependency");
  if (typeof o.proposed === "number") return { proposed: int(o, "proposed", owner) };
  return { change: changeId(text(o, "change", owner), owner) };
}

function proposed(raw: unknown, owner: string): ProposedChange {
  const o = record(raw, owner, "brief change");
  const priority = o.priority;
  if (typeof priority !== "string" || !isOneOf(PRIORITIES, priority)) {
    return corrupt(owner, "brief priority");
  }
  return {
    base: text(o, "base", owner),
    intent: text(o, "intent", owner),
    scope: text(o, "scope", owner),
    outOfScope: text(o, "outOfScope", owner),
    affected: strings(o, "affected", owner),
    constraints: strings(o, "constraints", owner),
    openQuestions: strings(o, "openQuestions", owner),
    priority,
    dependsOn: list(o, "dependsOn", owner).map((d) => dependency(d, owner)),
    tags: strings(o, "tags", owner),
    covers: ints(o, "covers", owner),
  };
}

function amendment(raw: unknown, owner: string): Amendment {
  const o = record(raw, owner, "brief amendment");
  return {
    changeId: changeId(text(o, "changeId", owner), owner),
    note: text(o, "note", owner),
    covers: ints(o, "covers", owner),
  };
}

export function parseBrief(textValue: string, owner: string): Brief {
  const o = record(json(textValue, owner, "brief"), owner, "brief");
  const noChange = o.noChangeReason;
  if (noChange !== undefined && typeof noChange !== "string") return corrupt(owner, "brief");
  return {
    decisions: strings(o, "decisions", owner),
    changes: list(o, "changes", owner).map((c) => proposed(c, owner)),
    amendments: list(o, "amendments", owner).map((a) => amendment(a, owner)),
    ...(noChange === undefined ? {} : { noChangeReason: noChange }),
  };
}

export function parseOutcome(textValue: string, owner: string): ShapingOutcome {
  const o = record(json(textValue, owner, "outcome"), owner, "outcome");
  const noChange = o.noChangeReason;
  if (noChange !== undefined && typeof noChange !== "string") return corrupt(owner, "outcome");
  return {
    created: list(o, "created", owner).map((c) => {
      const r = record(c, owner, "outcome");
      return {
        id: changeId(text(r, "id", owner), owner),
        name: text(r, "name", owner),
        index: int(r, "index", owner),
      };
    }),
    amended: list(o, "amended", owner).map((c) => {
      const r = record(c, owner, "outcome");
      return { id: changeId(text(r, "id", owner), owner), name: text(r, "name", owner) };
    }),
    ...(noChange === undefined ? {} : { noChangeReason: noChange }),
  };
}

function evidence(raw: unknown, owner: string): Evidence {
  const o = record(raw, owner, "evidence");
  if (o.kind === "file") {
    return { kind: "file", path: text(o, "path", owner), line: int(o, "line", owner) };
  }
  if (o.kind === "command") {
    return {
      kind: "command",
      command: text(o, "command", owner),
      output: text(o, "output", owner),
    };
  }
  if (o.kind === "link") return { kind: "link", url: text(o, "url", owner) };
  return corrupt(owner, "evidence kind");
}

export function parseEvidence(textValue: string, owner: string): readonly Evidence[] {
  const v = json(textValue, owner, "evidence");
  return Array.isArray(v) ? v.map((e) => evidence(e, owner)) : corrupt(owner, "evidence");
}
