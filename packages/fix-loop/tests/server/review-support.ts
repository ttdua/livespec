import { idOf, type FindingId, type SessionId } from "@livespec/contracts";
import type { LoopFinding } from "../../src/domain/facts.ts";
import type { ReviewSubject } from "../../src/domain/review-dispatch.ts";
import { CHANGE, loopFinding, loopRound } from "../testing/builders.ts";
import { unitDone } from "./scenarios.ts";
import { modelOf, must, setupLoop, type Loop } from "./test-support.ts";

export const IN_REVIEW = { phase: { id: "review", kind: "review", iteration: 1 } } as const;

export const PIN = { versionId: "pack-v1", phaseId: "review" };

/** Makes the pack answer a phase with one skill for `role`, and a pin. */
export function withPack(h: Loop, role: "reviewer" | "verifier"): void {
  h.pack.phase = {
    phase: { id: "review", kind: "review", gate: "human", checks: [], fragments: {} },
    iteration: 1,
    packRepo: "acme/pack",
    role,
    skills: [{ name: `${role}-checklist`, path: `/skills/${role}/SKILL.md`, required: true }],
  };
  h.pack.pinned = PIN;
}

/** Sessions the loop opened for reviewers and verifiers. */
export const subagents = (h: Loop) => h.sessions.opened.filter((r) => r.role !== "implementer");

type Asked = { readonly subject?: ReviewSubject; readonly persona?: string };

export async function dispatchReviewer(h: Loop, asked: Asked = {}) {
  h.clock.advance(1000);
  const subject = asked.subject ?? { kind: "change" };
  const result = await h.service.dispatchReviewer({ ...asked, changeId: CHANGE, subject });
  await h.idle();
  return result;
}

/** The text of the task a subagent received. */
export async function taskOfSubagent(h: Loop, index = -1): Promise<string> {
  const request = subagents(h).at(index);
  if (request === undefined) throw new Error("no subagent");
  return (await h.taskInputs(request.id))[0]?.text ?? "";
}

/** Dispatches the unit, lets `modelId` build it and finishes its round green. */
export async function buildGreen(h: Loop, modelId: string, unitId = h.unitIds[0]) {
  if (unitId === undefined) throw new Error("no unit");
  h.decide(modelOf(modelId), "broad");
  must(await h.dispatch(unitId));
  await h.finishRound(unitId);
}

export async function dispatchVerifier(h: Loop, findingIds: readonly FindingId[]) {
  h.clock.advance(1000);
  const result = await h.service.dispatchVerifier({ changeId: CHANGE, findingIds });
  await h.idle();
  return result;
}

/** The session, and so the key, of the first dispatch of a loop that opened no session before. */
export const FIRST = idOf("session", "session-1");

export const F1 = idOf("finding", "f-1");
export const F2 = idOf("finding", "f-2");

/** A change in review whose completed round 1 holds the open findings `f-1` and `f-2`. */
export async function withFindings(): Promise<Loop> {
  const h = await setupLoop([unitDone()]);
  h.setChange(IN_REVIEW);
  const findings = [loopFinding(), loopFinding({ id: F2, title: "No timeout" })];
  h.reviews.add(CHANGE, loopRound({ findings }));
  return h;
}

/** Changes one finding of round 1. */
export function patchFinding(h: Loop, id: FindingId, patch: Partial<LoopFinding>): void {
  h.reviews.patchFinding(id, patch);
}

export async function inReview(units = [unitDone()]): Promise<Loop> {
  const h = await setupLoop(units);
  h.setChange(IN_REVIEW);
  return h;
}

/** Ends the turn of a subagent session. */
export async function endTurnOf(h: Loop, sessionId: SessionId) {
  h.sessions.endTurn(sessionId);
  await h.idle();
}

export const reviewState = async (h: Loop, sessionId: SessionId) =>
  (await h.repo.review(sessionId))?.state;

export const remindersOf = (h: Loop, sessionId: SessionId) =>
  h.sessions.inputsOf(sessionId).filter((i) => i.key.startsWith("fix-loop:remind:"));
