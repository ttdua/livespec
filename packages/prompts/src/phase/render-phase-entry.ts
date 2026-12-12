import type { PhaseKind, Result } from "@livespec/contracts";
import { isPhaseKind, issueCollector, type InvalidPromptRequest } from "../issues.ts";
import { PROMPT_SET_VERSION } from "../version.ts";
import { PHASE_ASKS, PHASE_OUTPUTS } from "./phase-texts.ts";
import {
  checkPhaseContext,
  label,
  renderFacts,
  renderPackNotes,
  renderReturned,
  renderSkills,
  type PhaseContext,
} from "./phase-section.ts";

function buildPhaseEntry(ctx: PhaseContext, kind: PhaseKind): string {
  const sections = [
    renderFacts(ctx),
    renderReturned(ctx),
    `${label("asks")}\n${PHASE_ASKS[kind]}`,
    `${label("outputs")}\n${PHASE_OUTPUTS[kind]}`,
    renderPackNotes(ctx),
    renderSkills(ctx),
  ].filter((s) => s !== undefined);
  return `<phase-entered version="${PROMPT_SET_VERSION}">\n${sections.join("\n\n")}\n</phase-entered>`;
}

/** Renders the message the main session receives on every entry into a phase. */
export function renderPhaseEntry(ctx: PhaseContext): Result<string, InvalidPromptRequest> {
  const c = issueCollector();
  checkPhaseContext(c, "", ctx);
  const kind = ctx.phase.kind;
  // An unknown kind is already an issue, so finish() returns the error and the text is unused.
  return c.finish(isPhaseKind(kind) ? buildPhaseEntry(ctx, kind) : "");
}
