import {
  domainError,
  err,
  ok,
  type ChangeId,
  type DomainError,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import type { Change, ContextPackage } from "../domain/change.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import { createKeyedSerial } from "./keyed-serial.ts";
import { phaseEntryKey, sendPhaseEntry, type InputSlot } from "./phase-entry.ts";
import { attempt, currentSessionOf, logPortFailure } from "./port-effects.ts";
import type { IncomingFinding } from "./ports.ts";

type Step = Result<void, DomainError<"session-unavailable">>;

const unavailable = () =>
  err(domainError("session-unavailable", "the main session is unavailable"));

export const contextKey = (id: ChangeId) => `change:${id}:context`;

/** The context package as the text of the main session's first instruction. */
export function contextText(context: ContextPackage): string {
  const list = (title: string, items: readonly string[]) =>
    items.length === 0 ? [] : [`## ${title}`, ...items.map((item) => `- ${item}`)];
  return [
    "# Change context",
    context.summary,
    ...list("References", context.references),
    ...list("Notes", context.notes),
  ].join("\n\n");
}

/** The `## Incoming findings` section appended to the context; empty when there are none. */
export function incomingText(findings: readonly IncomingFinding[]): string {
  if (findings.length === 0) return "";
  const lines = findings.map(
    (f) =>
      `- ${f.title} [${f.severity}] at ${f.location} (from change ${f.originChangeId}, ${f.findingId}): ${f.reason}\n  Evidence: ${f.evidence}\n  Fix: ${f.fix}`,
  );
  return ["## Incoming findings", ...lines].join("\n\n");
}

/**
 * How `key` goes to `session`: `undefined` when the change's main session has it already, under the
 * key itself for the first session, else under its own key as a `signal`.
 */
async function slotFor(
  deps: ChangesServiceDeps,
  change: Change,
  session: SessionId,
  key: string,
): Promise<Result<InputSlot | undefined, DomainError<"session-unavailable">>> {
  const given = await attempt(
    async () => ok(await deps.inputs.given({ changeId: change.id, key })),
    "given-threw",
  );
  if (!given.ok) {
    logPortFailure(deps, "InputSink.given", change, given.error.code);
    return unavailable();
  }
  if (given.value === "held") return ok(undefined);
  if (given.value === "none") return ok({ session, key });
  return ok({ session, key: `${key}:${session}`, class: "signal" });
}

/** Reads the incoming findings; a throw is logged and returns undefined so Start stays committed. */
async function incomingOf(deps: ChangesServiceDeps, change: Change) {
  try {
    return await deps.incoming.of(change.id);
  } catch {
    logPortFailure(deps, "IncomingFindings.of", change, "incoming-threw");
    return undefined;
  }
}

async function giveContext(
  deps: ChangesServiceDeps,
  change: Change,
  session: SessionId,
): Promise<Step> {
  const slot = await slotFor(deps, change, session, contextKey(change.id));
  if (!slot.ok) return slot;
  if (slot.value === undefined) return ok(undefined);
  const incoming = await incomingOf(deps, change);
  if (incoming === undefined) return unavailable();
  const text = [contextText(change.context), incomingText(incoming)].filter(Boolean).join("\n\n");
  const { key } = slot.value;
  const inputClass = slot.value.class;
  const enqueued = await attempt(
    () =>
      deps.inputs.enqueue({
        projectId: change.projectId,
        sessionId: session,
        key,
        text,
        ...(inputClass && { class: inputClass }),
      }),
    "enqueue-threw",
  );
  if (enqueued.ok) return ok(undefined);
  logPortFailure(deps, "InputSink.enqueue", change, enqueued.error.code);
  return unavailable();
}

/** True when the change never moved: one `phase-entered` row and no return. */
async function atStartPosition(deps: ChangesServiceDeps, id: ChangeId): Promise<boolean> {
  const steps = await readRepo(deps).timeline(id);
  const entered = steps.filter((s) => s.kind === "phase-entered").length;
  return entered === 1 && !steps.some((s) => s.kind === "phase-returned");
}

/** The phase entry of the current position, a milestone unless that is the Start position. */
async function givePhaseEntry(
  deps: ChangesServiceDeps,
  change: Change,
  session: SessionId,
): Promise<Step> {
  if (change.state.stage !== "started") return unavailable();
  const key = phaseEntryKey(change.id, change.state.phase);
  const slot = await slotFor(deps, change, session, key);
  if (!slot.ok) return slot;
  if (slot.value === undefined) return ok(undefined);
  const milestone = !(await atStartPosition(deps, change.id));
  const sent = await sendPhaseEntry(deps, change, { ...slot.value, milestone });
  return sent.ok ? ok(undefined) : unavailable();
}

/** A failure is logged only, so that it does not fail a briefing for what was delivered. */
async function giveIncoming(deps: ChangesServiceDeps, change: Change): Promise<void> {
  try {
    await deps.incoming.handOver(change.id);
  } catch {
    logPortFailure(deps, "IncomingFindings.handOver", change, "hand-over-threw");
  }
}

async function giveLacking(deps: ChangesServiceDeps, id: ChangeId): Promise<Step> {
  const change = await readRepo(deps).get(id);
  if (change?.state.stage !== "started") return unavailable();
  const session = await currentSessionOf(deps, change);
  if (session === undefined) return unavailable();
  const context = await giveContext(deps, change, session);
  if (!context.ok) return context;
  const entry = await givePhaseEntry(deps, change, session);
  await giveIncoming(deps, change);
  return entry;
}

/**
 * Gives the change's current main session what it lacks: the context, then the current phase entry.
 * Once the context is given, the incoming findings are handed over, also when the phase entry
 * failed. Idempotent; a failure is logged and leaves the rest to a later call.
 */
export type BriefMainSession = (id: ChangeId) => Promise<Step>;

/** The briefings of one service: those of one change run one after the other. */
export function createBriefing(deps: ChangesServiceDeps): BriefMainSession {
  const serial = createKeyedSerial<ChangeId>();
  return (id) => serial(id, () => giveLacking(deps, id));
}
