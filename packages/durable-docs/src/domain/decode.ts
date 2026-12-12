import {
  domainError,
  err,
  isRecord,
  ok,
  parseId,
  type DocId,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import { normaliseText } from "./text.ts";
import type { DocKind, Scenario, StoredContent, WriteContent } from "./records.ts";

type Fail = DomainError<"invalid-op">;
type Rec = Readonly<Record<string, unknown>>;

class Invalid extends Error {}

function bad(what: string): never {
  throw new Invalid(what);
}

function record(raw: unknown, what: string): Rec {
  if (!isRecord(raw)) bad(`${what} must be an object`);
  return raw;
}

function str(o: Rec, key: string): string {
  const v = o[key];
  if (typeof v !== "string") bad(`${key} must be a string`);
  return v;
}

/** Free text: CRLF → LF, trailing whitespace trimmed. */
function text(o: Rec, key: string): string {
  return normaliseText(str(o, key));
}

/** Single-line field: no line breaks. */
function line(o: Rec, key: string): string {
  return lineValue(str(o, key), key);
}

function lineValue(v: string, what: string): string {
  if (/[\r\n]/.test(v)) bad(`${what} must be a single line`);
  return v;
}

function strings(o: Rec, key: string, single: boolean): readonly string[] {
  const v = o[key];
  if (!Array.isArray(v)) bad(`${key} must be an array`);
  return v.map((s: unknown) => {
    if (typeof s !== "string") bad(`${key} must contain strings`);
    return single ? lineValue(s, key) : s;
  });
}

function int(o: Rec, key: string): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) bad(`${key} must be an integer`);
  return v;
}

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function scenarios(o: Rec): readonly Scenario[] {
  const v = o["scenarios"];
  if (!Array.isArray(v)) bad("scenarios must be an array");
  return v.map((raw: unknown) => {
    const s = record(raw, "scenario");
    return {
      name: line(s, "name"),
      when: strings(s, "when", true),
      // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
      then: strings(s, "then", true),
    };
  });
}

function docId(o: Rec, key: string): DocId {
  return idValue(str(o, key), key);
}

function idValue(v: string, key: string): DocId {
  const parsed = parseId("doc", v);
  if (!parsed.ok) bad(`${key} must be a valid id`);
  return parsed.value;
}

function decision(o: Rec) {
  const status = str(o, "status");
  if (status !== "accepted" && status !== "superseded")
    bad("status must be accepted or superseded");
  const by = o["supersededBy"];
  if (by !== null && typeof by !== "string") bad("supersededBy must be an id or null");
  return {
    title: line(o, "title"),
    body: text(o, "body"),
    status,
    supersededBy: by === null ? null : idValue(by, "supersededBy"),
  } as const;
}

function capability(o: Rec) {
  const name = str(o, "name");
  if (!KEBAB.test(name)) bad("capability name must be kebab-case");
  return { name, purpose: text(o, "purpose"), paths: strings(o, "paths", true) };
}

function requirement(o: Rec) {
  return {
    capabilityId: docId(o, "capabilityId"),
    name: line(o, "name"),
    text: text(o, "text"),
    scenarios: scenarios(o),
  };
}

function decode(kind: DocKind, raw: unknown, stored: boolean): unknown {
  const o = record(raw, "content");
  switch (kind) {
    case "capability":
      return capability(o);
    case "requirement":
      return stored ? { ...requirement(o), position: int(o, "position") } : requirement(o);
    case "product":
    case "constraints":
      return { text: text(o, "text") };
    case "glossary-term":
      return { term: line(o, "term"), definition: text(o, "definition") };
    case "decision": {
      const d = decision(o);
      return stored && o["number"] !== undefined ? { ...d, number: int(o, "number") } : d;
    }
    default:
      return bad(`unknown kind ${String(kind)}`);
  }
}

function run<T>(kind: DocKind, raw: unknown, stored: boolean): Result<T, Fail> {
  try {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decode() returns the union for the runtime `kind`; the public generic K ties T to it, which TypeScript cannot express
    return ok(decode(kind, raw, stored) as T);
  } catch (e) {
    if (e instanceof Invalid) return err(domainError("invalid-op", e.message));
    throw e;
  }
}

/** Decodes caller-supplied content (no `position`, no `number`). */
export function decodeWrite<K extends DocKind>(
  kind: K,
  raw: unknown,
): Result<WriteContent<K>, Fail> {
  return run(kind, raw, false);
}

/** Decodes content stored on an op or version row. */
export function decodeStored<K extends DocKind>(
  kind: K,
  raw: unknown,
): Result<StoredContent<K>, Fail> {
  return run(kind, raw, true);
}
