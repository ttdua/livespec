import type { CapabilityTag, Logger, ShapingId } from "@livespec/contracts";
import { cutText, workBrief } from "@livespec/decider";
import type { ProjectService } from "@livespec/projects";
import { renderDataBlock } from "@livespec/prompts";
import { extractChips, formatChip } from "@livespec/references";
import type { ShapingDetail, ShapingsService, ShapingSource } from "@livespec/shapings";
import type { ShapingSessionSource } from "@livespec/session-pool/server";

/** Characters of one source's content kept in an agent's text, the last being `…`. */
const CONTEXT_SOURCE_MAX = 8000;

export type ShapingSessionSourceDeps = {
  readonly shapings: Pick<ShapingsService, "get" | "sources">;
  readonly projects: Pick<ProjectService, "get">;
  readonly logger: Logger;
};

type Related = ShapingDetail["related"][number];

function sourceLabel(s: ShapingSource): string {
  if (s.kind === "issue") return `Issue #${s.number}`;
  if (s.kind === "message") return `message ${s.messageId}`;
  return s.ref;
}

/** The tags of all sources, each once, in order of first appearance. */
function sourceTags(sources: readonly ShapingSource[]): readonly CapabilityTag[] {
  const seen = new Set<CapabilityTag>();
  for (const s of sources) for (const tag of s.tags ?? []) seen.add(tag);
  return [...seen];
}

const relatedLine = (r: Related) => `#${r.number} ${r.title} (${r.state}): ${r.reason}`;

const isUserMessage = (s: ShapingSource): boolean => s.kind === "message";

const inputClassOf = (s: ShapingSource) =>
  isUserMessage(s) ? ("instruction" as const) : ("signal" as const);

const briefTitle = (s: ShapingSource): string =>
  s.kind === "issue" ? `#${s.number} ${s.title}` : sourceLabel(s);

/** `text` with the label of every issue and pull request chip, the forge's title, replaced by `#<id>`. */
function withoutForgeTitles(text: string): string {
  let out = "";
  let copied = 0;
  for (const { reference, start, end } of extractChips(text)) {
    if (reference.kind !== "issue" && reference.kind !== "pull-request") continue;
    out += text.slice(copied, start) + formatChip(`#${reference.id}`, reference);
    copied = end;
  }
  return out + text.slice(copied);
}

/**
 * An issue's title and the source's content. Anything but a user message is in a data block; a
 * message is plain text without the titles of its issue and pull request chips.
 */
function sourceContent(s: ShapingSource): string {
  const raw = s.content ?? "";
  const shown = isUserMessage(s) ? withoutForgeTitles(raw) : raw;
  const content = cutText(shown, CONTEXT_SOURCE_MAX);
  if (isUserMessage(s)) return content;
  const parts = s.kind === "issue" ? [s.title, content] : [content];
  const text = parts.filter((part) => part !== "").join("\n\n");
  return text === "" ? "" : renderDataBlock({ source: "shaping-source", content: text });
}

function relatedSection(related: readonly Related[]): readonly string[] {
  if (related.length === 0) return [];
  const content = related.map((r) => `- ${relatedLine(r)}`).join("\n");
  return ["", "## Related issues", "", renderDataBlock({ source: "related-issues", content })];
}

/** Label, version and content of one source, the same in the context and in a later Input. */
const sourceBlock = (s: ShapingSource): string =>
  `### ${sourceLabel(s)} (version ${s.version})\n\n${sourceContent(s)}`;

/** Markdown of the Input that brings a source added after the context was written. */
export const shapingSourceText = (s: ShapingSource): string =>
  `A source was added to this Shaping.\n\n${sourceBlock(s)}`;

/** Markdown the agent receives as its first Input; the same Shaping always gives the same text. */
export function shapingContextText(s: ShapingDetail): string {
  const lines = [`# Shaping: ${s.title}`, "", "## Sources"];
  for (const source of s.sources) lines.push("", sourceBlock(source));
  lines.push(...relatedSection(s.related));
  lines.push("", "Use `read_forge` and `read_item` to read more of the project.");
  return lines.join("\n");
}

async function readSourcesThenShaping(
  shapings: ShapingSessionSourceDeps["shapings"],
  shapingId: ShapingId,
) {
  const stored = await shapings.sources(shapingId);
  const found = await shapings.get(shapingId);
  return { stored, found };
}

/** Reads an active Shaping into its session request and context; anything else → `undefined`. */
export function shapingSessionSource(deps: ShapingSessionSourceDeps): ShapingSessionSource {
  return {
    async read(shapingId: ShapingId, generation: number) {
      const { stored, found } = await readSourcesThenShaping(deps.shapings, shapingId);
      if (!found.ok || found.value.state.stage !== "active") return undefined;
      const shaping = found.value;
      const project = await deps.projects.get(shaping.projectId);
      if (!project.ok) {
        deps.logger.warn("shaping project not read", { shapingId, code: project.error.code });
        return undefined;
      }
      const tags = sourceTags(shaping.sources);
      return {
        request: {
          projectId: shaping.projectId,
          subject: { kind: "shaping", id: shapingId },
          role: "shaping",
          cwd: project.value.clonePath,
          work: tags.length === 0 ? { kind: "shaping" } : { kind: "shaping", sourceTags: tags },
          generation,
          taskId: `shaping:${shapingId}`,
          brief: workBrief({
            kind: "shaping",
            title: shaping.title,
            sources: shaping.sources.map((s) => ({
              title: briefTitle(s),
              body: s.content ?? "",
            })),
            related: shaping.related.map(relatedLine),
          }),
        },
        context: shapingContextText(shaping),
        covers: stored.at(-1)?.seq ?? 0,
        sources: stored.map((s) => ({
          seq: s.seq,
          class: inputClassOf(s),
          text: shapingSourceText(s),
        })),
      };
    },
  };
}
