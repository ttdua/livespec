export const LABELS = {
  facts: "## Facts",
  returned: "## Returned from an earlier phase",
  asks: "## What this phase asks",
  outputs: "## Outputs in livespec",
  packNotes: "## Pack notes",
  skills: "## Skills",
  required: "Required:",
  optional: "Optional:",
  none: "none",
  task: "## Task",
  goal: "Goal:",
  doneWhen: "Done when:",
  earlierGates: "Gate approvals of earlier iterations do not count.",
  readSkill: "Read this skill before your first action:",
} as const satisfies Readonly<Record<string, string>>;

export type LabelKey = keyof typeof LABELS;
