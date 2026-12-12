import type { Result, SessionRole } from "@livespec/contracts";
import { coreSkillName } from "../core-skills/index.ts";
import { LABELS } from "../labels.ts";
import {
  isAbsolutePath,
  isSessionRole,
  issueCollector,
  type InvalidPromptRequest,
} from "../issues.ts";
import { roleMarker } from "../version.ts";
import { COMMIT_RULE, PACK_RULE, PROTOCOL } from "./protocol.ts";
import {
  isReviewerPersona,
  PERSONA_SECTIONS,
  ROLE_SECTIONS,
  type ReviewerPersona,
} from "./roles.ts";

export type RolePromptRequest = Readonly<{ role: string; persona?: string; coreSkillPath: string }>;

const COMMITS_CODE: readonly SessionRole[] = ["main", "implementer"];

function buildRolePrompt(
  role: SessionRole,
  persona: ReviewerPersona | undefined,
  coreSkillPath: string,
): string {
  const sections = [
    roleMarker(role, persona),
    ROLE_SECTIONS[role],
    ...(persona === undefined ? [] : [PERSONA_SECTIONS[persona]]),
    PROTOCOL,
    ...(COMMITS_CODE.includes(role) ? [COMMIT_RULE] : []),
    PACK_RULE,
    `${LABELS.readSkill}\n- ${coreSkillName(role)} — ${coreSkillPath}`,
  ];
  return sections.join("\n\n");
}

/** Renders the stable role prompt; equal input gives byte-identical output. */
export function renderRolePrompt(req: RolePromptRequest): Result<string, InvalidPromptRequest> {
  const c = issueCollector();
  const role = isSessionRole(req.role) ? req.role : undefined;
  const persona =
    req.persona !== undefined && isReviewerPersona(req.persona) ? req.persona : undefined;
  const personaOk = role === "reviewer" ? persona !== undefined : req.persona === undefined;

  c.check(role !== undefined, "role", "role must be a session role");
  c.check(
    personaOk,
    "persona",
    "persona is required for reviewer, unknown or not allowed for this role",
  );
  c.check(
    isAbsolutePath(req.coreSkillPath),
    "coreSkillPath",
    "coreSkillPath must be an absolute path",
  );

  const text =
    role === undefined || !personaOk ? "" : buildRolePrompt(role, persona, req.coreSkillPath);
  return c.finish(text);
}
