import { formatReference } from "@livespec/references";
import type { Brief, ShapingDetail, ShapingStep } from "@livespec/shapings";
import { listBlock, NO_DETAIL, referencesBlock, REPLACED, textBlock } from "./detail-blocks.ts";
import { evidenceText } from "./evidence.ts";
import { requestDetailOf } from "./row-detail.ts";
import { parseRowKey } from "./row-keys.ts";
import { isLatestBrief, stepText } from "./shaping-rows.ts";
import type { DetailBlock, RowDetail, ShapingFacts } from "./types.ts";

const briefBlocks = (brief: Brief): readonly DetailBlock[] => [
  ...listBlock(brief.decisions),
  ...listBlock(brief.changes.map((c) => `${c.base}: ${c.intent}`)),
  ...listBlock(brief.amendments.map((a) => a.note)),
  ...(brief.noChangeReason === undefined ? [] : [textBlock(brief.noChangeReason)]),
];

function outcomeBlocks({ state }: ShapingDetail): readonly DetailBlock[] {
  if (state.stage !== "approved") return [];
  const { created, amended, noChangeReason } = state.outcome;
  return [
    ...referencesBlock(
      [...created, ...amended].map((c) => ({
        label: c.name,
        ref: formatReference({ kind: "change", id: c.id, version: 1 }),
      })),
    ),
    ...(noChangeReason === undefined ? [] : [textBlock(noChangeReason)]),
  ];
}

/** Findings carry the time of the step that recorded them. */
const findingLines = (detail: ShapingDetail, step: ShapingStep): readonly string[] =>
  detail.findings
    .filter((f) => f.recordedAt.getTime() === step.at.getTime())
    .map((f) => [f.claim, f.status, ...f.evidence.map(evidenceText)].join(" · "));

function documentsOf(facts: ShapingFacts, step: ShapingStep): readonly DetailBlock[] {
  if (step.kind === "approved") return outcomeBlocks(facts.detail);
  if (step.kind !== "brief-submitted") return [];
  if (!isLatestBrief(facts.steps, step)) return REPLACED;
  return facts.detail.brief === undefined ? [] : briefBlocks(facts.detail.brief);
}

function reportOf(facts: ShapingFacts, step: ShapingStep): readonly DetailBlock[] {
  if (step.kind === "findings-recorded") return listBlock(findingLines(facts.detail, step));
  const note = stepText(step);
  return note === undefined ? [] : [textBlock(note)];
}

/** What a row of a Shaping returned and wrote; `undefined` for a key it does not have. */
export function shapingRowDetail(rawKey: string, facts: ShapingFacts): RowDetail | undefined {
  const key = parseRowKey(rawKey);
  if (key?.kind === "request") return requestDetailOf(key, facts.requests);
  if (key?.kind !== "step") return undefined;
  const step = facts.steps.find((s) => s.seq === key.seq);
  if (step === undefined) return undefined;
  return { ...NO_DETAIL, report: reportOf(facts, step), documents: documentsOf(facts, step) };
}
