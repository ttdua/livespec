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

function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max - 1;
  if (end > 0 && isHighSurrogate(text.charCodeAt(end - 1))) end -= 1;
  return `${text.slice(0, end)}…`;
}

/** Tracks whether any bound changed the brief. */
class Cut {
  hit = false;
  text(value: string | undefined, max: number): string | undefined {
    if (value === undefined) return undefined;
    const out = cutText(value, max);
    if (out !== value) this.hit = true;
    return out;
  }
  list(value: readonly string[] | undefined): readonly string[] | undefined {
    if (value === undefined) return undefined;
    if (value.length > LIST_MAX) this.hit = true;
    return value
      .slice(0, LIST_MAX)
      .map((item) => cutText(item, SHORT_TEXT_MAX))
      .map((item, i) => {
        if (item !== value[i]) this.hit = true;
        return item;
      });
  }
  sources(
    value: readonly { title: string; body: string }[] | undefined,
  ): readonly { title: string; body: string }[] | undefined {
    if (value === undefined) return undefined;
    if (value.length > LIST_MAX) this.hit = true;
    return value.slice(0, LIST_MAX).map((item) => ({
      title: this.text(item.title, SHORT_TEXT_MAX) ?? "",
      body: this.text(item.body, LONG_TEXT_MAX) ?? "",
    }));
  }
}

const jsonLength = (value: object) => JSON.stringify(value).length;

/** Parts in priority order, highest first; the last parts are dropped first. */
function fit<B extends WorkBrief>(
  original: WorkBrief,
  base: B,
  parts: readonly Partial<Omit<B, "kind">>[],
  cut: Cut,
): WorkBrief {
  const assemble = (count: number): B =>
    parts.slice(0, count).reduce<B>((acc, part) => ({ ...acc, ...part }), base);
  if (
    !cut.hit &&
    original.truncated === undefined &&
    jsonLength(assemble(parts.length)) <= WORK_BRIEF_MAX_CHARS
  )
    return original;
  for (let count = parts.length; count > 0; count -= 1) {
    const marked = { ...assemble(count), truncated: true as const };
    if (jsonLength(marked) <= WORK_BRIEF_MAX_CHARS) return marked;
  }
  return { ...base, truncated: true };
}

export function boundWorkBrief(brief: WorkBrief): WorkBrief {
  const cut = new Cut();
  switch (brief.kind) {
    case "change-main": {
      const name = cut.text(brief.name, SHORT_TEXT_MAX);
      const summary = cut.text(brief.summary, LONG_TEXT_MAX);
      const references = cut.list(brief.references);
      const notes = cut.list(brief.notes);
      return fit(
        brief,
        { kind: brief.kind },
        [
          name === undefined ? {} : { name },
          summary === undefined ? {} : { summary },
          references === undefined ? {} : { references },
          notes === undefined ? {} : { notes },
        ],
        cut,
      );
    }
    case "shaping": {
      const title = cut.text(brief.title, SHORT_TEXT_MAX);
      const sources = cut.sources(brief.sources);
      const related = cut.list(brief.related);
      return fit(
        brief,
        { kind: brief.kind },
        [
          title === undefined ? {} : { title },
          sources === undefined ? {} : { sources },
          related === undefined ? {} : { related },
        ],
        cut,
      );
    }
    case "implementer": {
      const title = cut.text(brief.title, SHORT_TEXT_MAX);
      const description = cut.text(brief.description, LONG_TEXT_MAX);
      const lastFailure = cut.text(brief.lastFailure, LONG_TEXT_MAX);
      const acceptance = cut.list(brief.acceptance);
      const files = cut.list(brief.files);
      return fit(
        brief,
        { kind: brief.kind },
        [
          title === undefined ? {} : { title },
          description === undefined ? {} : { description },
          lastFailure === undefined ? {} : { lastFailure },
          acceptance === undefined ? {} : { acceptance },
          files === undefined ? {} : { files },
        ],
        cut,
      );
    }
    case "reviewer": {
      const summary = cut.text(brief.summary, LONG_TEXT_MAX);
      return fit(
        brief,
        { kind: brief.kind },
        [
          brief.persona === undefined ? {} : { persona: brief.persona },
          brief.diff === undefined ? {} : { diff: brief.diff },
          summary === undefined ? {} : { summary },
        ],
        cut,
      );
    }
    case "verifier": {
      const target = cut.text(brief.target, SHORT_TEXT_MAX);
      const scope = cut.text(brief.scope, SHORT_TEXT_MAX);
      return fit(
        brief,
        { kind: brief.kind },
        [target === undefined ? {} : { target }, scope === undefined ? {} : { scope }],
        cut,
      );
    }
    case "scout": {
      const question = cut.text(brief.question, LONG_TEXT_MAX);
      const scope = cut.text(brief.scope, SHORT_TEXT_MAX);
      return fit(
        brief,
        { kind: brief.kind },
        [question === undefined ? {} : { question }, scope === undefined ? {} : { scope }],
        cut,
      );
    }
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
