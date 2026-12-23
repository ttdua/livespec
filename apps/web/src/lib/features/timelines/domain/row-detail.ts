import type { TimelineStep } from "@livespec/changes";
import { parseId } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import type { RequestRow } from "@livespec/requests";
import type { RoundView } from "@livespec/reviews";
import type { Receipt, UnitView } from "@livespec/units";
import { hasDocument, isLatestOfKind, isPhaseStep, type PhaseStep } from "./change-steps.ts";
import { listBlock, NO_DETAIL, referencesBlock, REPLACED, textBlock } from "./detail-blocks.ts";
import { receiptReport } from "./receipt-report.ts";
import { answerText } from "./request-row.ts";
import { parseRowKey, type RowKey } from "./row-keys.ts";
import { specItems } from "./spec-items.ts";
import type { ChangeFacts, DetailBlock, RowDetail, RowExtras } from "./types.ts";
import { stepFinish } from "./unit-lines.ts";

function phaseBrief(
  facts: ChangeFacts,
  step: PhaseStep,
  inputs: RowExtras["inputs"],
): readonly DetailBlock[] {
  const key = `change:${facts.change.id}:phase:${step.phaseId}:${step.iteration ?? 1}`;
  const entry = inputs.find((i) => i.idempotencyKey === key);
  return entry === undefined ? [] : [textBlock(entry.text)];
}

function phaseDocuments(
  facts: ChangeFacts,
  step: PhaseStep,
  extras: RowExtras,
): readonly DetailBlock[] {
  if (!hasDocument(step)) return [];
  if (!isLatestOfKind(facts, step)) return REPLACED;
  const items =
    step.phaseKind === "specify"
      ? specItems(extras.delta, extras.living)
      : facts.units.units
          .filter((u) => !u.dropped)
          .toSorted((a, b) => a.position - b.position)
          .map((u) => ({
            label: u.name,
            ref: formatReference({ kind: "unit", id: u.id, version: 1 }),
          }));
  return referencesBlock(items);
}

/** The stored notes end with one per `context-amended` step; the ones before came with the change. */
function contextBrief(facts: ChangeFacts, step: TimelineStep): readonly DetailBlock[] {
  const { summary, references, notes } = facts.change.context;
  const amendments = facts.steps
    .filter((s) => s.kind === "context-amended")
    .toSorted((a, b) => a.seq - b.seq);
  const given = Math.max(0, notes.length - amendments.length);
  if (step.kind === "created") {
    return [textBlock(summary), ...listBlock(references), ...listBlock(notes.slice(0, given))];
  }
  const note = notes[given + amendments.findIndex((s) => s.seq === step.seq)];
  return note === undefined ? [] : [textBlock(note)];
}

function dependencyReport(step: TimelineStep, names: RowExtras["names"]): readonly DetailBlock[] {
  const items = (step.detail ?? "").split(",").flatMap((raw) => {
    const id = parseId("change", raw);
    if (!id.ok) return [];
    const ref = formatReference({ kind: "change", id: id.value, version: 1 });
    return [{ label: names.get(id.value) ?? "Change", ref }];
  });
  return referencesBlock(items);
}

function stepDetail(facts: ChangeFacts, step: TimelineStep, extras: RowExtras): RowDetail {
  if (isPhaseStep(step)) {
    return {
      brief: phaseBrief(facts, step, extras.inputs),
      report: [],
      documents: phaseDocuments(facts, step, extras),
    };
  }
  if (step.kind === "created" || step.kind === "context-amended") {
    return { ...NO_DETAIL, brief: contextBrief(facts, step) };
  }
  if (step.kind === "dependency-wait") {
    return { ...NO_DETAIL, report: dependencyReport(step, extras.names) };
  }
  return NO_DETAIL;
}

function contractBrief(unit: UnitView): readonly DetailBlock[] {
  const { verify, files, scenarios, depends } = unit.contract;
  return [
    textBlock(`Verify: ${verify}`),
    ...listBlock(files),
    ...listBlock(scenarios.map((s) => s.name)),
    ...(depends.length === 0 ? [] : [textBlock(`Depends on: ${depends.join(", ")}`)]),
  ];
}

/** The contract the work of `receipt` followed; only the unit's current one is stored. */
const contractAt = (unit: UnitView, receipt: Receipt | undefined): readonly DetailBlock[] =>
  receipt === undefined || receipt.digest === unit.digest ? contractBrief(unit) : REPLACED;

function unitDetail(facts: ChangeFacts, unitId: string, seq: number): RowDetail | undefined {
  const unit = facts.units.units.find((u) => u.id === unitId);
  const receipt = unit?.receipts.find((r) => r.seq === seq);
  if (unit === undefined || receipt === undefined) return undefined;
  const finish = stepFinish(facts, unit, receipt);
  return {
    brief: contractAt(unit, receipt),
    report: finish === undefined ? [] : receiptReport(finish),
    documents: [],
  };
}

function reviewDetail(facts: ChangeFacts, round: RoundView): RowDetail {
  const { subject } = round;
  const unit =
    subject.kind === "unit" ? facts.units.units.find((u) => u.id === subject.unitId) : undefined;
  const reviewed = unit?.receipts.findLast((r) => r.at.getTime() <= round.openedAt.getTime());
  return {
    brief: [
      ...(unit === undefined ? [] : contractAt(unit, reviewed)),
      textBlock(`Reviewed commit ${round.headSha}`),
    ],
    report: [
      ...(round.summary === undefined ? [] : [textBlock(round.summary)]),
      ...listBlock(
        round.findings.map((f) => `${f.severity} · ${f.title} · ${f.disposition?.kind ?? "open"}`),
      ),
    ],
    documents: [],
  };
}

function requestDetail(request: RequestRow): RowDetail {
  const { answer } = request;
  const notes = answer === undefined || answer.notes.trim() === "" ? [] : [textBlock(answer.notes)];
  return {
    brief: [textBlock(request.ask), textBlock(request.whyNow)],
    report: answer === undefined ? [] : [textBlock(answerText(answer)), ...notes],
    documents: [],
  };
}

/** The detail of the request a key names, among `requests`. */
export function requestDetailOf(
  key: Extract<RowKey, { kind: "request" }>,
  requests: readonly RequestRow[],
): RowDetail | undefined {
  const request = requests.find((r) => r.id === key.requestId);
  return request === undefined ? undefined : requestDetail(request);
}

/** What a row or unit step of a change was given, returned and wrote; `undefined` when unknown. */
export function rowDetail(
  rawKey: string,
  facts: ChangeFacts,
  extras: RowExtras,
): RowDetail | undefined {
  const key = parseRowKey(rawKey);
  if (key === undefined) return undefined;
  if (key.kind === "request") return requestDetailOf(key, facts.requests);
  if (key.kind === "unit") return unitDetail(facts, key.unitId, key.seq);
  if (key.kind === "review") {
    const round = facts.rounds.find((r) => r.id === key.reviewId);
    return round === undefined ? undefined : reviewDetail(facts, round);
  }
  const step = facts.steps.find((s) => s.seq === key.seq);
  return step === undefined ? undefined : stepDetail(facts, step, extras);
}
