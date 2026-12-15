import type { CapabilityTag, Logger, ShapingId } from "@livespec/contracts";
import { cutText, workBrief } from "@livespec/decider";
import type { ProjectService } from "@livespec/projects";
import type { ShapingDetail, ShapingsService } from "@livespec/shapings";
import type { ShapingSessionSource } from "@livespec/session-pool/server";

/** Characters of one source's content kept in the context text, the last being `…`. */
const CONTEXT_SOURCE_MAX = 8000;

export type ShapingSessionSourceDeps = {
  readonly shapings: Pick<ShapingsService, "get">;
  readonly projects: Pick<ProjectService, "get">;
  readonly logger: Logger;
};

type Source = ShapingDetail["sources"][number];
type Related = ShapingDetail["related"][number];

function sourceLabel(s: Source): string {
  switch (s.kind) {
    case "issue":
      return `#${s.number} ${s.title}`;
    case "message":
      return `message ${s.messageId}`;
    default:
      return s.ref;
  }
}

/** The tags of all sources, each once, in order of first appearance. */
function sourceTags(sources: readonly Source[]): readonly CapabilityTag[] {
  const seen = new Set<CapabilityTag>();
  for (const s of sources) for (const tag of s.tags ?? []) seen.add(tag);
  return [...seen];
}

const relatedLine = (r: Related) => `#${r.number} ${r.title} (${r.state}): ${r.reason}`;

/** Markdown the agent receives as its first Input; the same Shaping always gives the same text. */
export function shapingContextText(s: ShapingDetail): string {
  const lines = [`# Shaping: ${s.title}`, "", "## Sources"];
  for (const source of s.sources) {
    lines.push(
      "",
      `### ${sourceLabel(source)} (version ${source.version})`,
      "",
      cutText(source.content ?? "", CONTEXT_SOURCE_MAX),
    );
  }
  if (s.related.length > 0) {
    lines.push("", "## Related issues", "", ...s.related.map((r) => `- ${relatedLine(r)}`));
  }
  lines.push("", "Use `read_forge` and `read_item` to read more of the project.");
  return lines.join("\n");
}

/** Reads an active Shaping into its session request and context; anything else → `undefined`. */
export function shapingSessionSource(deps: ShapingSessionSourceDeps): ShapingSessionSource {
  return {
    async read(shapingId: ShapingId, generation: number) {
      const found = await deps.shapings.get(shapingId);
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
              title: sourceLabel(s),
              body: s.content ?? "",
            })),
            related: shaping.related.map(relatedLine),
          }),
        },
        context: shapingContextText(shaping),
      };
    },
  };
}
