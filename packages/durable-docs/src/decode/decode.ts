import {
  domainError,
  err,
  isOneOf,
  ok,
  parseId,
  type DocId,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import * as v from "valibot";
import { normaliseText } from "../domain/text.ts";
import {
  DOC_KINDS,
  type DocKind,
  type StoredContent,
  type StoredTagged,
  type VersionContent,
  type WriteContent,
  type WrittenContent,
} from "../domain/records.ts";

type Fail = DomainError<"invalid-op">;

/** Free text: CRLF → LF, trailing whitespace trimmed. */
const text = v.pipe(v.string(), v.transform(normaliseText));

/** Single-line field: no line breaks. */
const line = v.pipe(v.string(), v.regex(/^[^\r\n]*$/, "must be a single line"));

const index = v.pipe(v.number(), v.integer(), v.minValue(0));

export const docIdSchema = v.pipe(
  v.string(),
  v.rawTransform(({ dataset, addIssue, NEVER }): DocId => {
    const parsed = parseId("doc", dataset.value);
    if (!parsed.ok) {
      addIssue({ message: "must be a valid id" });
      return NEVER;
    }
    return parsed.value;
  }),
);

/** A scenario of a requirement as written. */
export const scenario = v.object({
  name: line,
  when: v.array(line),
  // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
  then: v.array(line),
});

/** A capability as written. */
export const capability = v.object({
  name: v.pipe(v.string(), v.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be kebab-case")),
  purpose: text,
  paths: v.array(line),
});

/** Fields of a written requirement. */
export const requirementFields = {
  capabilityId: docIdSchema,
  name: line,
  text,
  scenarios: v.array(scenario),
};

/** Fields of a written decision. */
export const decisionFields = {
  title: line,
  body: text,
  status: v.picklist(["accepted", "superseded"]),
  supersededBy: v.nullable(docIdSchema),
};

/** A product or constraints document as written. */
export const textDoc = v.object({ text });

/** A glossary term as written. */
export const glossaryTerm = v.object({ term: line, definition: text });

/** Content as callers write it: no `position`, no decision `number`; unknown keys are dropped. */
const writeSchemas: { [K in DocKind]: v.GenericSchema<unknown, WriteContent<K>> } = {
  capability,
  requirement: v.object(requirementFields),
  product: textDoc,
  constraints: textDoc,
  "glossary-term": glossaryTerm,
  decision: v.object(decisionFields),
};

/** Content as stored on an op: a decision add has no number yet. */
const storedSchemas: { [K in DocKind]: v.GenericSchema<unknown, StoredContent<K>> } = {
  capability,
  requirement: v.object({ ...requirementFields, position: index }),
  product: textDoc,
  constraints: textDoc,
  "glossary-term": glossaryTerm,
  decision: v.object({ ...decisionFields, number: v.exactOptional(index) }),
};

/** A stored version's decision always has its number. */
const versionDecision = v.object({ ...decisionFields, number: index });

function describe(issue: v.BaseIssue<unknown>): string {
  const path = v.getDotPath(issue) ?? "content";
  return `${path}: ${issue.message}`;
}

function run<T>(schema: v.GenericSchema<unknown, T>, raw: unknown): Result<T, Fail> {
  const parsed = v.safeParse(schema, raw);
  if (parsed.success) return ok(parsed.output);
  return err(domainError("invalid-op", parsed.issues.map(describe).join("; ")));
}

/** Decodes with `schema` and pairs the content with its kind, so `kind` discriminates `content`. */
function tagged<K extends DocKind, C>(kind: K, schema: v.GenericSchema<unknown, C>) {
  return (raw: unknown): Result<{ readonly kind: K; readonly content: C }, Fail> => {
    const decoded = run(schema, raw);
    return decoded.ok ? ok({ kind, content: decoded.value }) : decoded;
  };
}

type Decoders<T extends { readonly kind: DocKind }> = {
  [K in DocKind]: (raw: unknown) => Result<Extract<T, { kind: K }>, Fail>;
};

const writeDecoders: Decoders<WrittenContent> = {
  capability: tagged("capability", capability),
  requirement: tagged("requirement", writeSchemas.requirement),
  product: tagged("product", textDoc),
  constraints: tagged("constraints", textDoc),
  "glossary-term": tagged("glossary-term", glossaryTerm),
  decision: tagged("decision", writeSchemas.decision),
};

const storedDecoders: Decoders<StoredTagged> = {
  capability: tagged("capability", capability),
  requirement: tagged("requirement", storedSchemas.requirement),
  product: tagged("product", textDoc),
  constraints: tagged("constraints", textDoc),
  "glossary-term": tagged("glossary-term", glossaryTerm),
  decision: tagged("decision", storedSchemas.decision),
};

const versionDecoders: Decoders<VersionContent> = {
  ...storedDecoders,
  decision: tagged("decision", versionDecision),
};

const unknownKind = (kind: string) => err(domainError("invalid-op", `unknown kind ${kind}`));

/** Decodes caller-supplied content (no `position`, no `number`) of a typed kind. */
export function decodeWrite<K extends DocKind>(
  kind: K,
  raw: unknown,
): Result<WriteContent<K>, Fail> {
  return run(writeSchemas[kind], raw);
}

/** Decodes content stored on an op of a typed kind. */
export function decodeStored<K extends DocKind>(
  kind: K,
  raw: unknown,
): Result<StoredContent<K>, Fail> {
  return run(storedSchemas[kind], raw);
}

/** Like `decodeWrite` for an untrusted kind: the result pairs `kind` with its content. */
export function decodeWritten(kind: string, raw: unknown): Result<WrittenContent, Fail> {
  if (!isOneOf(DOC_KINDS, kind)) return unknownKind(kind);
  return writeDecoders[kind](raw);
}

/** Like `decodeStored` for an untrusted kind. */
export function decodeStoredTagged(kind: string, raw: unknown): Result<StoredTagged, Fail> {
  if (!isOneOf(DOC_KINDS, kind)) return unknownKind(kind);
  return storedDecoders[kind](raw);
}

/** Decodes a stored version's content, paired with its kind. */
export function decodeVersion(kind: string, raw: unknown): Result<VersionContent, Fail> {
  if (!isOneOf(DOC_KINDS, kind)) return unknownKind(kind);
  return versionDecoders[kind](raw);
}
