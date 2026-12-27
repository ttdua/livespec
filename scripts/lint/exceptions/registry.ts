import type { Project } from "./project.ts";

/** One place a check flags. `line` is 1-based; `refusal` says why no entry can approve it. */
export type Finding = {
  readonly file: string;
  readonly line?: number;
  readonly content: string;
  readonly refusal?: string;
};

/** A class of exception, named as in `lint/exceptions.json`, found by reading the project. */
export type Kind = {
  readonly name: string;
  findings(project: Project): readonly Finding[];
};

/** One approved exception from `lint/exceptions.json`. */
export type Entry = {
  readonly kind: string;
  readonly file: string;
  readonly content: string;
  readonly reason: string;
  readonly approvedBy: string;
};

const FIELDS: readonly string[] = ["kind", "file", "content", "reason", "approvedBy"];

type Parsed = { readonly entry: Entry } | { readonly problem: string };
type Text = { readonly text: string } | { readonly problem: string };

/** Whether the value is a plain object, not `null` and not an array. */
/** The 1-based line of the character at `offset` in `source`. */
export const lineOf = (source: string, offset: number): number =>
  source.slice(0, offset).split("\n").length;

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function textField(where: string, record: Readonly<Record<string, unknown>>, name: string): Text {
  const value = record[name];
  if (value === undefined) return { problem: `${where}: missing field "${name}"` };
  if (typeof value !== "string" || value.trim() === "")
    return { problem: `${where}: "${name}" must be a non-blank string` };
  return { text: value };
}

function parseEntry(index: number, value: unknown, kinds: readonly string[]): Parsed {
  const where = `lint/exceptions.json[${index}]`;
  if (!isRecord(value)) return { problem: `${where}: must be an object` };
  const extra = Object.keys(value).find((key) => !FIELDS.includes(key));
  if (extra !== undefined) return { problem: `${where}: unknown field "${extra}"` };
  const kind = textField(where, value, "kind");
  if ("problem" in kind) return kind;
  if (!kinds.includes(kind.text))
    return { problem: `${where}: kind "${kind.text}" is not one of ${kinds.join(", ")}` };
  const file = textField(where, value, "file");
  if ("problem" in file) return file;
  const content = textField(where, value, "content");
  if ("problem" in content) return content;
  const reason = textField(where, value, "reason");
  if ("problem" in reason) return reason;
  const approvedBy = textField(where, value, "approvedBy");
  if ("problem" in approvedBy) return approvedBy;
  return {
    entry: {
      kind: kind.text,
      file: file.text,
      content: content.text,
      reason: reason.text,
      approvedBy: approvedBy.text,
    },
  };
}

/**
 * Validates the parsed `lint/exceptions.json`. Returns the valid entries and one problem per
 * invalid entry, each starting with `lint/exceptions.json[<index>]: `; a value that is not an
 * array gives one problem and no entries.
 */
export function parseEntries(
  raw: unknown,
  kinds: readonly string[],
): { entries: readonly Entry[]; problems: readonly string[] } {
  if (!Array.isArray(raw))
    return { entries: [], problems: ["lint/exceptions.json: must be an array"] };
  const list: readonly unknown[] = raw;
  const entries: Entry[] = [];
  const problems: string[] = [];
  for (const [index, value] of list.entries()) {
    const parsed = parseEntry(index, value, kinds);
    if ("problem" in parsed) problems.push(parsed.problem);
    else entries.push(parsed.entry);
  }
  return { entries, problems };
}

const keyOf = (kind: string, file: string, content: string): string =>
  JSON.stringify([kind, file, content]);

/**
 * Compares findings with entries by kind, file and content; the line never matters. Each entry
 * approves one finding. Returns one message per unapproved or refused finding, then one per
 * entry that matches no finding. A refused finding is reported even when an entry matches it.
 * Entry messages use the entry's position in `entries`, which is its registry index only when
 * every registry entry is valid.
 */
export function compare(
  findings: ReadonlyMap<string, readonly Finding[]>,
  entries: readonly Entry[],
): readonly string[] {
  const pool = new Map<string, number[]>();
  for (const [index, entry] of entries.entries()) {
    const key = keyOf(entry.kind, entry.file, entry.content);
    pool.set(key, [...(pool.get(key) ?? []), index]);
  }
  const matched = new Set<number>();
  const messages: string[] = [];
  for (const [kind, list] of findings) {
    for (const finding of list) {
      const place = finding.line === undefined ? finding.file : `${finding.file}:${finding.line}`;
      const approval = pool.get(keyOf(kind, finding.file, finding.content))?.shift();
      if (approval !== undefined) matched.add(approval);
      if (finding.refusal !== undefined) {
        messages.push(
          `${place}: ${kind} cannot be approved (${finding.refusal}): ${finding.content}`,
        );
      } else if (approval === undefined) {
        messages.push(
          `${place}: ${kind} without an approved entry in lint/exceptions.json: ${finding.content}`,
        );
      }
    }
  }
  for (const [index, entry] of entries.entries()) {
    if (!matched.has(index))
      messages.push(
        `lint/exceptions.json[${index}]: matches no ${entry.kind} in ${entry.file}: ${entry.content}`,
      );
  }
  return messages;
}
