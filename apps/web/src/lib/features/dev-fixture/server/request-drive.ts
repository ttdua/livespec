import type { ChangeId, ProjectId, RequestId, SessionId } from "@livespec/contracts";
import type { RequestView } from "@livespec/requests";
import type { RequestStep } from "../schemas/request-seed.ts";
import { unwrap } from "./board-seed-steps.ts";
import { driveBaseRun, rewritePlan } from "./plan-seed.ts";
import type { RequestSeedPorts } from "./request-seed-ports.ts";
import {
  editDraft,
  emptyDraft,
  mergeGateChange,
  retargetReference,
  takeName,
} from "./review-drive.ts";
import { writeSpecDelta } from "./specs-seed.ts";
import { CITED_REQUIREMENT } from "./request-seed.ts";

type Target = { projectId: ProjectId; requestId: RequestId };

/** Enough of a generated id to keep the change names of repeated edits apart. */
const EDIT_SUFFIX_LENGTH = 12;

function askerOf(view: RequestView): SessionId {
  if (view.asker === undefined) throw new Error(`drive: request ${view.id} has no asker`);
  return view.asker;
}

async function reviseContent(
  ports: RequestSeedPorts,
  view: RequestView,
  content: RequestView["content"],
): Promise<void> {
  unwrap(await ports.requests.revise(view.id, content, { sessionId: askerOf(view) }));
}

async function removeOption(
  ports: RequestSeedPorts,
  view: RequestView,
  optionId: string,
): Promise<void> {
  const options = view.content.options.filter((o) => o.id !== optionId);
  if (options.length === view.content.options.length) {
    throw new Error(`drive: request ${view.id} has no option ${optionId}`);
  }
  await reviseContent(ports, view, { ...view.content, options });
}

/** Gives the cited requirement a new version through a change of its own. */
async function editRequirement(ports: RequestSeedPorts, projectId: ProjectId): Promise<void> {
  await writeSpecDelta(ports.specs, projectId, {
    change: `edit-cap-${ports.ids.next("event").slice(-EDIT_SUFFIX_LENGTH)}`,
    op: "change-requirement",
    target: CITED_REQUIREMENT,
    apply: true,
  });
}

function changeOf({ id, subject }: RequestView): ChangeId {
  if (subject.kind !== "change") throw new Error(`drive: request ${id} is about no change`);
  return subject.changeId;
}

async function apply(ports: RequestSeedPorts, target: Target, step: RequestStep): Promise<void> {
  if (step.kind === "edit-requirement") {
    return editRequirement(ports, target.projectId);
  }
  if (step.kind === "take-name") {
    return takeName(ports, target.projectId, step.name);
  }
  if (step.kind === "withdraw") {
    unwrap(await ports.requests.withdraw(target.requestId, step.reason));
    return;
  }
  const view = unwrap(await ports.requests.get(target.requestId));
  if (step.kind === "reply") {
    unwrap(await ports.requests.reply(view.id, askerOf(view), step.text));
  } else if (step.kind === "revise") {
    const { content } = view;
    await reviseContent(ports, view, { ...content, ask: step.ask ?? content.ask });
  } else if (step.kind === "edit-draft") {
    await editDraft(ports, view, step.edit);
  } else if (step.kind === "empty-draft") {
    await emptyDraft(ports, view);
  } else if (step.kind === "retarget-reference") {
    await retargetReference(ports, view);
  } else if (step.kind === "merge") {
    await mergeGateChange(ports, view);
  } else if (step.kind === "write-plan") {
    await rewritePlan(ports, { ...target, changeId: changeOf(view) }, step.edit);
  } else if (step.kind === "base-run") {
    await driveBaseRun(ports, { ...target, changeId: changeOf(view) }, step);
  } else if (step.kind === "remove-option") {
    await removeOption(ports, view, step.optionId);
  } else {
    const { contentVersion } = view;
    unwrap(await ports.answers.answer(view.id, { optionId: step.optionId, contentVersion }));
  }
}

/** Applies one step to a seeded request, as its asker or the user would; throws when refused. */
export async function driveRequestOn(
  ports: RequestSeedPorts,
  { step, ...target }: Target & { step: RequestStep },
): Promise<void> {
  await apply(ports, target, step);
  await ports.runEffects();
}

/** The stored rounds of a request, with the comments no view shows; throws for an unknown one. */
export async function requestRoundsOn(ports: RequestSeedPorts, requestId: RequestId) {
  const { rounds } = unwrap(await ports.requests.get(requestId));
  return rounds.map(({ round, outcome, notes, comments }) => ({
    round,
    outcome,
    notes: notes ?? "",
    comments: comments ?? [],
  }));
}
