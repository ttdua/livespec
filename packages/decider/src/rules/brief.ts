import type { Size, WorkBrief } from "@livespec/contracts";
import { assertNever } from "./exhaustive.ts";
import type { ReviewerPersona } from "./work.ts";

export const LONG_TEXT_MAX = 2000;
export const SHORT_TEXT_MAX = 300;
export const LIST_MAX = 20;
export const WORK_BRIEF_MAX_CHARS = 4000;

export type WorkBriefSource =
  | {
      kind: "change-main";
      name: string;
      summary: string;
      references: readonly string[];
      notes: readonly string[];
    }
  | {
      kind: "shaping";
      title: string;
      sources: readonly { title: string; body: string }[];
      related: readonly string[];
    }
  | {
      kind: "implementer";
      title: string;
      description: string;
      acceptance: readonly string[];
      files: readonly string[];
      fixRound: number;
      lastFailure?: string;
    }
  | {
      kind: "reviewer";
      persona?: ReviewerPersona;
      diff: { files: number; lines: number };
      summary: string;
    }
  | { kind: "verifier"; target: string; scope: string }
  | { kind: "scout"; question: string; scope: string };

const isHighSurrogate = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;

export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max - 1;
  if (end > 0 && isHighSurrogate(text.charCodeAt(end - 1))) end -= 1;
  return `${text.slice(0, end)}…`;
}

/** A bounded value and whether the bound changed it. */
type Bounded<T> = { readonly value: T | undefined; readonly hit: boolean };
type ListItem = { title: string; body: string };

const boundText = (value: string | undefined, max: number): Bounded<string> => {
  if (value === undefined) return { value, hit: false };
  const out = cutText(value, max);
  return { value: out, hit: out !== value };
};

const boundList = (value: readonly string[] | undefined): Bounded<readonly string[]> => {
  if (value === undefined) return { value, hit: false };
  const items = value.slice(0, LIST_MAX).map((item) => cutText(item, SHORT_TEXT_MAX));
  return {
    value: items,
    hit: value.length > LIST_MAX || items.some((item, i) => item !== value[i]),
  };
};

const boundSources = (value: readonly ListItem[] | undefined): Bounded<readonly ListItem[]> => {
  if (value === undefined) return { value, hit: false };
  const cuts = value.slice(0, LIST_MAX).map((item) => ({
    title: boundText(item.title, SHORT_TEXT_MAX),
    body: boundText(item.body, LONG_TEXT_MAX),
  }));
  return {
    value: cuts.map((c) => ({ title: c.title.value ?? "", body: c.body.value ?? "" })),
    hit: value.length > LIST_MAX || cuts.some((c) => c.title.hit || c.body.hit),
  };
};

/** One field of brief variant V: present in the part only when it has a value. */
type Field<V extends WorkBrief> = {
  readonly part: Readonly<Record<string, unknown>>;
  /** Phantom: ties the field to its brief variant at the type level; never set. */
  readonly brief?: V;
  readonly hit: boolean;
};

const field = <V extends WorkBrief, K extends keyof Omit<V, "kind" | "truncated">>(
  key: K,
  bounded: Bounded<V[K]>,
): Field<V> => ({
  part: bounded.value === undefined ? {} : { [key]: bounded.value },
  hit: bounded.hit,
});

const jsonLength = (value: object) => JSON.stringify(value).length;

/** Fields in priority order, highest first; the last fields are dropped first. */
function fit<V extends WorkBrief>(original: V, fields: readonly Field<V>[]): WorkBrief {
  const base: WorkBrief = { kind: original.kind };
  const assemble = (count: number): WorkBrief =>
    fields.slice(0, count).reduce<WorkBrief>((acc, { part }) => ({ ...acc, ...part }), base);
  if (
    !fields.some((f) => f.hit) &&
    original.truncated === undefined &&
    jsonLength(assemble(fields.length)) <= WORK_BRIEF_MAX_CHARS
  )
    return original;
  for (let count = fields.length; count > 0; count -= 1) {
    const marked = { ...assemble(count), truncated: true as const };
    if (jsonLength(marked) <= WORK_BRIEF_MAX_CHARS) return marked;
  }
  return { ...base, truncated: true };
}

export function boundWorkBrief(brief: WorkBrief): WorkBrief {
  switch (brief.kind) {
    case "change-main":
      return fit(brief, [
        field("name", boundText(brief.name, SHORT_TEXT_MAX)),
        field("summary", boundText(brief.summary, LONG_TEXT_MAX)),
        field("references", boundList(brief.references)),
        field("notes", boundList(brief.notes)),
      ]);
    case "shaping":
      return fit(brief, [
        field("title", boundText(brief.title, SHORT_TEXT_MAX)),
        field("sources", boundSources(brief.sources)),
        field("related", boundList(brief.related)),
      ]);
    case "implementer":
      return fit(brief, [
        field("title", boundText(brief.title, SHORT_TEXT_MAX)),
        field("description", boundText(brief.description, LONG_TEXT_MAX)),
        field("lastFailure", boundText(brief.lastFailure, LONG_TEXT_MAX)),
        field("acceptance", boundList(brief.acceptance)),
        field("files", boundList(brief.files)),
      ]);
    case "reviewer":
      return fit(brief, [
        field("persona", { value: brief.persona, hit: false }),
        field("diff", { value: brief.diff, hit: false }),
        field("summary", boundText(brief.summary, LONG_TEXT_MAX)),
      ]);
    case "verifier":
      return fit(brief, [
        field("target", boundText(brief.target, SHORT_TEXT_MAX)),
        field("scope", boundText(brief.scope, SHORT_TEXT_MAX)),
      ]);
    case "scout":
      return fit(brief, [
        field("question", boundText(brief.question, LONG_TEXT_MAX)),
        field("scope", boundText(brief.scope, SHORT_TEXT_MAX)),
      ]);
    default:
      return assertNever(brief);
  }
}

const sizeOf = (n: number, small: number, medium: number): Size =>
  n <= small ? "small" : n <= medium ? "medium" : "large";

const text = (key: string, value: string) => (value === "" ? {} : { [key]: value });
const list = <T>(key: string, value: readonly T[]) => (value.length === 0 ? {} : { [key]: value });

function rawBrief(source: WorkBriefSource): WorkBrief {
  switch (source.kind) {
    case "change-main":
      return {
        kind: source.kind,
        ...text("name", source.name),
        ...text("summary", source.summary),
        ...list("references", source.references),
        ...list("notes", source.notes),
      };
    case "shaping":
      return {
        kind: source.kind,
        ...text("title", source.title),
        ...list("sources", source.sources),
        ...list("related", source.related),
      };
    case "implementer":
      return {
        kind: source.kind,
        ...text("title", source.title),
        ...text("description", source.description),
        ...(source.fixRound >= 1 ? text("lastFailure", source.lastFailure ?? "") : {}),
        ...list("acceptance", source.acceptance),
        ...list("files", source.files),
      };
    case "reviewer":
      return {
        kind: source.kind,
        ...(source.persona === undefined ? {} : { persona: source.persona }),
        diff: {
          files: sizeOf(source.diff.files, 5, 20),
          lines: sizeOf(source.diff.lines, 100, 500),
        },
        ...text("summary", source.summary),
      };
    case "verifier":
      return {
        kind: source.kind,
        ...text("target", source.target),
        ...text("scope", source.scope),
      };
    case "scout":
      return {
        kind: source.kind,
        ...text("question", source.question),
        ...text("scope", source.scope),
      };
    default:
      return assertNever(source);
  }
}

export function workBrief(source: WorkBriefSource): WorkBrief {
  return boundWorkBrief(rawBrief(source));
}
