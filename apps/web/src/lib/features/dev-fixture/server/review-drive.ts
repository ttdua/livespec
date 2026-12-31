import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { DeltaOp } from "@livespec/durable-docs";
import type { RequestView } from "@livespec/requests";
import type { RequestStep } from "../schemas/request-seed.ts";
import { createChange, unwrap } from "./board-seed-steps.ts";
import type { RequestSeedPorts } from "./request-seed-ports.ts";
import { ADDED_REQUIREMENT, DRAFT_SCENARIO } from "./review-seed.ts";

type DraftEdit = Extract<RequestStep, { kind: "edit-draft" }>["edit"];

type RequirementOp = Extract<DeltaOp, { kind: "requirement" }>;

type Written = NonNullable<RequirementOp["content"]>;

/** The requirement each edit rewrites, and what the agent makes of it. */
const EDITS: Record<DraftEdit, { on: "add" | "change"; to: (content: Written) => Written }> = {
  text: {
    on: "change",
    to: (content) => ({
      ...content,
      text: "Each client IP SHALL be capped, answers cached. Retries count too.",
    }),
  },
  rename: {
    on: "change",
    to: (content) => ({
      ...content,
      name: "Per-client cap",
      text: "Each client SHALL be capped, answers cached.",
    }),
  },
  "remove-scenario": {
    on: "add",
    to: (content) => ({
      ...content,
      scenarios: content.scenarios.filter((s) => s.name !== DRAFT_SCENARIO),
    }),
  },
};

function changeOf({ id, subject }: RequestView): ChangeId {
  if (subject.kind !== "change") throw new Error(`drive: request ${id} is about no change`);
  return subject.changeId;
}

/** Rewrites one requirement of the seeded gate's delta, as its agent would. */
export async function editDraft(
  ports: RequestSeedPorts,
  view: RequestView,
  edit: DraftEdit,
): Promise<void> {
  const changeId = changeOf(view);
  const { on, to } = EDITS[edit];
  const delta = await ports.drafts.draft(view.projectId, changeId);
  for (const o of delta?.ops ?? []) {
    if (o.kind !== "requirement" || o.op !== on || o.content === null) continue;
    if (on === "add" && o.content.name !== ADDED_REQUIREMENT) continue;
    const write = { projectId: view.projectId, changeId, itemId: o.itemId };
    unwrap(await ports.specs.docs.writeDelta({ ...write, op: "change", content: to(o.content) }));
    return;
  }
  throw new Error(`drive: the delta of ${changeId} has no requirement to ${edit}`);
}

/** Creates a change called `name`, so the next approval that shows that name is refused. */
export async function takeName(
  ports: RequestSeedPorts,
  projectId: ProjectId,
  name: string,
): Promise<void> {
  await createChange({ ports: ports.steps, projectId, scenario: "drive" }, name);
}
