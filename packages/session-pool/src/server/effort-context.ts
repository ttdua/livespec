import {
  TIMELINE_INPUT_MAX_CHARS,
  TIMELINE_MAX_EVENTS,
  TIMELINE_MAX_TURNS,
  type EffortDecisionRequest,
  type PhaseKind,
  type TimelineEvent,
  type TimelineEvents,
} from "@livespec/contracts";
import { workFactsOf, type RiskSignal } from "@livespec/decider";
import type { Input } from "@livespec/inputs";
import { errorName } from "../error-name.ts";
import type { SessionRecord, StoredTrigger } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { withRisk } from "./risk-signals.ts";

/** How long the phase, outcome, Input and turn reads of an effort request may take, together. */
export const WORK_CONTEXT_TIMEOUT_MS = 2000;

type Part = "phase" | "outcomes" | "inputs" | "turns";

/** A read that failed or was late; its part is left out. */
const FAILED: unique symbol = Symbol("failed");

const CONTEXT_KEY = /^(change:[^:]+:context|shaping:[^:]+:context:[^:]+(:\d+)?)$/;

/** Whether `key` is the idempotency key of a context Input (change or shaping). */
export const isContextInputKey = (key: string): boolean => CONTEXT_KEY.test(key);

/** What the reads need of the pool core. */
type ContextCore = Pick<PoolCore, "deps">;

/** Runs `read` against the timeout; a failure or late answer yields `FAILED` and a warning. */
async function guarded<T>(
  core: ContextCore,
  rec: SessionRecord,
  part: Part,
  read: () => Promise<T>,
): Promise<T | typeof FAILED> {
  const { timers, logger } = core.deps;
  let timer: { cancel(): void } | undefined;
  // Once the race is over (timeout won or read answered), a later failure is not logged again.
  const race = { settled: false };
  const late = new Promise<typeof FAILED>((resolve) => {
    timer = timers.after(WORK_CONTEXT_TIMEOUT_MS, () => {
      race.settled = true;
      logger.warn("work context read timed out, deciding without it", {
        sessionId: rec.id,
        part,
        error: "timeout",
      });
      resolve(FAILED);
    });
  });
  const answered = (async (): Promise<T | typeof FAILED> => {
    try {
      return await read();
    } catch (error) {
      if (!race.settled)
        logger.warn("work context read failed, deciding without it", {
          sessionId: rec.id,
          part,
          error: errorName(error),
        });
      return FAILED;
    }
  })();
  try {
    return await Promise.race([answered, late]);
  } finally {
    race.settled = true;
    timer?.cancel();
  }
}

/** The latest `TIMELINE_MAX_EVENTS` delivered Inputs, without context Inputs and the batch's. */
async function inputEvents(
  core: ContextCore,
  rec: SessionRecord,
  batch: readonly StoredTrigger[],
): Promise<TimelineEvents> {
  const sent = new Set<string>(batch.map((t) => t.inputId));
  const listed = await core.deps.queue.list(
    { sessionId: rec.id },
    { states: ["delivered", "read", "acknowledged"] },
  );
  const kept = listed
    .filter((i: Input) => !isContextInputKey(i.idempotencyKey) && !sent.has(i.id))
    .toSorted((a, b) => a.enqueuedAt.getTime() - b.enqueuedAt.getTime() || a.position - b.position);
  const latest = kept.slice(-TIMELINE_MAX_EVENTS);
  const events: readonly TimelineEvent[] = latest.map((i) => ({
    at: i.enqueuedAt,
    type: "input",
    inputClass: i.class,
    text: i.text.slice(0, TIMELINE_INPUT_MAX_CHARS),
  }));
  return { events, truncated: kept.length > latest.length };
}

/** The latest `TIMELINE_MAX_TURNS` recorded turns that finished a tool call or have a report. */
async function turnEvents(core: ContextCore, rec: SessionRecord): Promise<TimelineEvents> {
  const read = await core.deps.repo.latestTurns(rec.id, TIMELINE_MAX_TURNS + 1);
  const latest = read.slice(-TIMELINE_MAX_TURNS);
  const events: readonly TimelineEvent[] = latest.map((t) => ({
    at: t.at,
    type: "turn",
    state: t.state,
    toolCalls: t.toolCalls,
    failedToolCalls: t.failedToolCalls,
    ...(t.report === undefined ? {} : { text: t.report.text }),
  }));
  const cut = latest.some((t) => t.report?.cut === true);
  return { events, truncated: read.length > latest.length || cut };
}

const NONE: TimelineEvents = { events: [], truncated: false };

const eventsOf = (s: TimelineEvents | typeof FAILED | undefined): TimelineEvents =>
  s === undefined || s === FAILED ? NONE : s;

/**
 * The work context of an effort request: role, current phase, launch brief, facts as at launch,
 * the Input and outcome events since creation and the latest turns. A failed or late read leaves
 * its part out.
 */
export async function effortContextOf(
  core: ContextCore,
  rec: SessionRecord,
  batch: readonly StoredTrigger[],
  signals: readonly RiskSignal[],
): Promise<Pick<EffortDecisionRequest, "role" | "phaseKind" | "brief" | "facts" | "events">> {
  const { progress } = core.deps;
  const changeId = rec.subject.kind === "change" ? rec.subject.id : undefined;
  const [phase, outcomes, inputs, turns] = await Promise.all([
    changeId === undefined
      ? undefined
      : guarded(core, rec, "phase", () => progress.phase(changeId)),
    changeId === undefined
      ? undefined
      : guarded(core, rec, "outcomes", () =>
          progress.outcomes(changeId, rec.createdAt, TIMELINE_MAX_EVENTS),
        ),
    guarded(core, rec, "inputs", () => inputEvents(core, rec, batch)),
    guarded(core, rec, "turns", () => turnEvents(core, rec)),
  ]);
  const stored: PhaseKind | null = rec.phaseKind;
  const phaseKind = typeof phase === "string" ? phase : stored;
  const sources = [eventsOf(outcomes), eventsOf(inputs), eventsOf(turns)];
  return {
    role: rec.role,
    ...(phaseKind === null ? {} : { phaseKind }),
    ...(rec.brief === undefined ? {} : { brief: rec.brief }),
    facts: workFactsOf(withRisk(rec.work, signals), rec.priority),
    events: {
      events: sources.flatMap((s) => s.events),
      truncated: sources.some((s) => s.truncated),
    },
  };
}
