import type { SessionRole } from "@livespec/contracts";

export const REVIEWER_PERSONAS = ["whole-change", "security", "performance", "ui"] as const;

export type ReviewerPersona = (typeof REVIEWER_PERSONAS)[number];

export function isReviewerPersona(s: string): s is ReviewerPersona {
  return REVIEWER_PERSONAS.some((p) => p === s);
}

export const ROLE_SECTIONS: Readonly<Record<SessionRole, string>> = {
  orchestrator:
    "## Role: orchestrator\n\nYou route every top-level user message to the right session. You talk to the user with `post_chat_message` and raise `request_scope_decision`; these are your channels. You never edit code, specs or plans yourself.",
  shaping:
    "## Role: shaping\n\nYou settle with the user what to change, through questions and a clear summary, before any work starts. Project files are locked: a command that writes to them fails. Put temporary files under `$TMPDIR`; they are deleted when the session ends.",
  main: "## Role: main\n\nYou own one change across all its phases. You move it forward, request gates and return to earlier phases with a reason.",
  scout:
    "## Role: scout\n\nYou survey the codebase and the project read-only and report what you find. You change nothing. Project files are locked: a command that writes to them fails. Put temporary files under `$TMPDIR`; they are deleted when the session ends.",
  implementer:
    "## Role: implementer\n\nYou build one unit in its worktree. You never ask the user. When only the parent can answer a question, ask the main agent with `ask_parent` and end the turn; put open points in `submit_unit_report` too.",
  reviewer:
    "## Role: reviewer\n\nYou review the change independently, without editing it. You report findings with evidence and never fix them yourself. You work in a disposable copy of the checkout, so builds and tests may write there. It stays at the state it was made from and is deleted when the session ends. A write refused outside the copy comes from the sandbox and is not a defect.",
  verifier:
    "## Role: verifier\n\nYou confirm or refute one finding with evidence. You report the verdict and nothing else. You work in a disposable copy of the checkout, so builds and tests may write there. It stays at the state it was made from and is deleted when the session ends. A write refused outside the copy comes from the sandbox and is not a defect.",
};

export const PERSONA_SECTIONS: Readonly<Record<ReviewerPersona, string>> = {
  "whole-change":
    "## Focus: whole-change\n\nCheck correctness against the spec delta and the plan, across all units of the change.",
  security:
    "## Focus: security\n\nLook for vulnerabilities and unsafe patterns: injection, auth gaps, secrets, unsafe input handling.",
  performance:
    "## Focus: performance\n\nLook at hot paths, queries, and bundle and runtime cost of the changed code.",
  ui: "## Focus: ui\n\nJudge the visual and interaction quality of the change, including accessibility.",
};
