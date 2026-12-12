import type { PhaseKind } from "@livespec/contracts";

/** How every phase ends: the gate named in the facts decides, never the text. */
const ENDING =
  "Finish by requesting the gate with `request_gate` unless the facts show `self` (for `escalating`, when `get_status` lists it as required), then call `next_phase`.";

export const SHARED_RULES = [
  "- No spec, plan or task-list file is written; those live in livespec and only its tools change them.",
  "- To ask the human, call `ask_question`; for human approval, call `request_gate`.",
  "- Asking never blocks the work: while other work remains, never stop the turn to wait for the answer; keep working on what does not depend on it. When nothing else can be done, end the turn; the answer arrives later as an Input.",
  "- Nothing is pushed.",
].join("\n");

const outputs = (mapping: readonly string[]): string => `${mapping.join("\n")}\n${SHARED_RULES}`;

export const PHASE_ASKS: Readonly<Record<PhaseKind, string>> = {
  specify: `Shape what the change must do: turn the request into requirements and scenarios, and explain the approach in a proposal or design. Ask open questions before you commit to a reading. ${ENDING}`,
  plan: `Break the agreed specification into an ordered plan of small, verifiable tasks with acceptance criteria and checks. ${ENDING}`,
  build: `Implement the plan unit by unit: work one unit at a time, verify each, commit the code, and hand independent work to subagents where it helps. ${ENDING}`,
  review: `Review the finished work against the specification and the plan; collect findings from independent reviewers, answer them, and fix what is valid. ${ENDING}`,
  ship: `Make the change ready to land: bring the durable documentation up to date and confirm every check is green. ${ENDING}`,
};

export const PHASE_OUTPUTS: Readonly<Record<PhaseKind, string>> = {
  specify: outputs([
    "- A spec, requirements and scenarios: call `edit_spec_delta`.",
    "- A proposal or design: call `write_change_document`.",
  ]),
  plan: outputs(["- A plan, tasks or a todo list: call `write_plan`."]),
  build: outputs([
    "- A unit's work: call `start_unit`, commit as you go, then call `finish_unit`; or hand the unit to a subagent with `dispatch_subagent`.",
  ]),
  review: outputs([
    "- A review: dispatch reviewers with `dispatch_subagent`.",
    "- A rebuttal to findings: call `rebut_findings`.",
  ]),
  ship: outputs(["- A documentation update: call `write_durable_docs_table`."]),
};
