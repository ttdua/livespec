import { ok, type Result } from "@livespec/contracts";
import { isPhaseKind, issueCollector, type InvalidPromptRequest } from "../issues.ts";
import { LABELS } from "../labels.ts";
import { PROMPT_SET_VERSION } from "../version.ts";
import { PHASE_ASKS, PHASE_OUTPUTS } from "./phase-texts.ts";
import {
  checkPhaseContext,
  renderFacts,
  renderPackNotes,
  renderReturned,
  renderSkills,
  type PhaseContext,
} from "./phase-section.ts";

function buildPhaseEntry(ctx: PhaseContext): string {
  const kind = ctx.phase.kind;
  const sections = [
    renderFacts(ctx),
    renderReturned(ctx),
    isPhaseKind(kind) ? `${LABELS["asks"]}\n${PHASE_ASKS[kind]}` : undefined,
    isPhaseKind(kind) ? `${LABELS["outputs"]}\n${PHASE_OUTPUTS[kind]}` : undefined,
    renderPackNotes(ctx),
    renderSkills(ctx),
  ].filter((s) => s !== undefined);
  return `<phase-entered version="${PROMPT_SET_VERSION}">\n${sections.join("\n\n")}\n</phase-entered>`;
}

/** Renders the message the main session receives on every entry into a phase. */
export function renderPhaseEntry(ctx: PhaseContext): Result<string, InvalidPromptRequest> {
  const c = issueCollector();
  checkPhaseContext(c, "", ctx);
  const checked = c.finish(null);
  return checked.ok ? ok(buildPhaseEntry(ctx)) : checked;
}

export type { PhaseContext, PhaseSkill } from "./phase-section.ts";
