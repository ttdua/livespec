import type { RequestKind } from "@livespec/contracts";

export const REQUEST_KIND_LABELS: Readonly<Record<RequestKind, string>> = {
  "shaping-review": "Shaping review",
  "define-gate": "Define gate",
  "plan-gate": "Plan gate",
  "ship-gate": "Ship gate",
  question: "Question",
  stuck: "Stuck",
  amendment: "Amendment",
  "new-dependency": "New dependency",
  "scope-decision": "Scope decision",
};
