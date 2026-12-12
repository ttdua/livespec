import { ok, type Result } from "@livespec/contracts";
import { checkDataBlock, renderDataBlock, type DataBlock } from "../data-block.ts";
import { isSingleLine, issueCollector, type InvalidPromptRequest } from "../issues.ts";
import { LABELS } from "../labels.ts";
import {
  checkPhaseContext,
  renderPhaseSections,
  type PhaseContext,
} from "../phase/phase-section.ts";
import { PROMPT_SET_VERSION } from "../version.ts";

export type TaskPacketRequest = Readonly<{
  phase?: PhaseContext;
  goal: string;
  facts: readonly Readonly<{ label: string; value: string }>[];
  doneWhen: string;
  data: readonly DataBlock[];
}>;

function renderTask(req: TaskPacketRequest): string {
  return [
    [
      LABELS["task"],
      `${LABELS["goal"]} ${req.goal}`,
      ...req.facts.map((f) => `${f.label}: ${f.value}`),
      `${LABELS["doneWhen"]} ${req.doneWhen}`,
    ].join("\n"),
    ...req.data.map(renderDataBlock),
  ].join("\n\n");
}

function buildTaskPacket(req: TaskPacketRequest): string {
  const sections = [
    ...(req.phase === undefined ? [] : renderPhaseSections(req.phase)),
    renderTask(req),
  ];
  return `<task version="${PROMPT_SET_VERSION}">\n${sections.join("\n\n")}\n</task>`;
}

/** Renders a subagent's first Input; only the task section varies between packets. */
export function renderTaskPacket(req: TaskPacketRequest): Result<string, InvalidPromptRequest> {
  const c = issueCollector();
  if (req.phase !== undefined) checkPhaseContext(c, "phase.", req.phase);
  c.check(req.goal !== "", "goal", "goal must not be empty");
  c.check(req.doneWhen !== "", "doneWhen", "doneWhen must not be empty");
  req.facts.forEach((f, i) => {
    c.check(
      f.label !== "" && isSingleLine(f.label),
      `facts.${i}.label`,
      "label must be one non-empty line",
    );
    c.check(
      f.value !== "" && isSingleLine(f.value),
      `facts.${i}.value`,
      "value must be one non-empty line",
    );
  });
  req.data.forEach((d, i) => checkDataBlock(c, `data.${i}.source`, d));
  const checked = c.finish(null);
  return checked.ok ? ok(buildTaskPacket(req)) : checked;
}
