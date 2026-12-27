import type { Project } from "./project.ts";
import type { Finding } from "./registry.ts";

const SKIPS = "bun fmt skips this script block";

/** The name of a `<script>` tag, in any letter case. */
const SCRIPT_TAG = /<script(?=[\s/>])/giu;

/** One attribute of a tag, with its value as written. */
const ATTRIBUTE = /[\s/]*([^\s"'=>/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/y;

const TAG_END = /[\s/]*>/y;

/** The values of `lang` that name TypeScript, with their quotes. */
const TYPESCRIPT: ReadonlySet<string> = new Set(["ts", '"ts"', "'ts'"]);

/** Whether `bun fmt` may skip a script block for this attribute. */
function isSkipped(name: string, value: string | undefined): boolean {
  if (name.startsWith("{")) return true;
  const key = name.toLowerCase();
  if (key === "lang") return value === undefined || !TYPESCRIPT.has(value);
  return key === "type";
}

/**
 * The opening tag at `start`, whose attributes begin at `from`, when `bun fmt` may skip its block
 * or the tag cannot be read; `undefined` otherwise.
 */
function skippedTag(source: string, start: number, from: number): string | undefined {
  const attribute = new RegExp(ATTRIBUTE);
  attribute.lastIndex = from;
  let end = from;
  let skipped = false;
  for (let match = attribute.exec(source); match !== null; match = attribute.exec(source)) {
    skipped ||= isSkipped(match[1] ?? "", match[2]);
    end = attribute.lastIndex;
  }
  const close = new RegExp(TAG_END);
  close.lastIndex = end;
  const closed = close.test(source);
  if (closed && !skipped) return undefined;
  const lineEnd = source.indexOf("\n", end);
  const tagEnd = closed ? close.lastIndex : lineEnd < 0 ? source.length : lineEnd;
  return source.slice(start, tagEnd).replaceAll(/\s+/g, " ").trim();
}

function fileFindings(file: string, source: string): readonly Finding[] {
  return Array.from(source.matchAll(SCRIPT_TAG)).flatMap((match) => {
    const content = skippedTag(source, match.index, match.index + match[0].length);
    if (content === undefined) return [];
    const line = source.slice(0, match.index).split("\n").length;
    return [{ file, line, content, refusal: SKIPS }];
  });
}

/**
 * A refused finding for each `<script>` tag of a production component that has a `type` attribute
 * or a `lang` other than `ts`, or that cannot be read: `bun fmt` would skip its block without a
 * word.
 */
export function componentScriptFindings(project: Project): readonly Finding[] {
  return project.production
    .filter((file) => file.endsWith(".svelte"))
    .flatMap((file) => fileFindings(file, project.read(file)));
}
