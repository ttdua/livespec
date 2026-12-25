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

const recordedCount = (step: ShapingStep): number => Number(step.detail ?? 0);

/** Each step recorded as many findings as its detail says, numbered on from the step before. */
function findingLines({ detail, steps }: ShapingFacts, step: ShapingStep): readonly string[] {
  const from = steps
    .filter((s) => s.kind === "findings-recorded" && s.seq < step.seq)
    .reduce((sum, s) => sum + recordedCount(s), 0);
  return detail.findings
    .toSorted((a, b) => a.seq - b.seq)
    .slice(from, from + recordedCount(step))
    .map((f) => [f.claim, f.status, ...f.evidence.map(evidenceText)].join(" · "));
}

function documentsOf(facts: ShapingFacts, step: ShapingStep): readonly DetailBlock[] {
  if (step.kind === "approved") return outcomeBlocks(facts.detail);
  if (step.kind !== "brief-submitted") return [];
  if (!isLatestBrief(facts.steps, step)) return REPLACED;
  return facts.detail.brief === undefined ? [] : briefBlocks(facts.detail.brief);
}

function reportOf(facts: ShapingFacts, step: ShapingStep): readonly DetailBlock[] {
  if (step.kind === "findings-recorded") return listBlock(findingLines(facts, step));
  const note = stepText(step);
  return note === undefined ? [] : [textBlock(note)];
}

/** The notes the user closed the review `requestId` with; a request row does not hold them. */
function changesNote({ steps }: ShapingFacts, requestId: string): string | undefined {
  const brief = steps.find((s) => s.kind === "brief-submitted" && s.detail === requestId);
  if (brief === undefined) return undefined;
  return steps.find((s) => s.kind === "changes-requested" && s.round === brief.round)?.detail;
}

function requestDetail(
  key: Parameters<typeof requestDetailOf>[0],
  facts: ShapingFacts,
): RowDetail | undefined {
  const detail = requestDetailOf(key, facts.requests);
  const note = changesNote(facts, key.requestId);
  return detail === undefined || note === undefined
    ? detail
    : { ...detail, report: [textBlock(note)] };
}

/** What a row of a Shaping returned and wrote; `undefined` for a key it does not have. */
export function shapingRowDetail(rawKey: string, facts: ShapingFacts): RowDetail | undefined {
  const key = parseRowKey(rawKey);
  if (key?.kind === "request") return requestDetail(key, facts);
  if (key?.kind !== "step") return undefined;
  const step = facts.steps.find((s) => s.seq === key.seq);
  if (step === undefined) return undefined;
  return { ...NO_DETAIL, report: reportOf(facts, step), documents: documentsOf(facts, step) };
}
