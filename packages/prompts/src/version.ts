import type { SessionRole } from "@livespec/contracts";
import type { ReviewerPersona } from "./role/roles.ts";

export const PROMPT_SET_VERSION = 4;

export function roleMarker(role: SessionRole, persona?: ReviewerPersona): string {
  const personaPart = persona === undefined ? "" : ` · persona: ${persona}`;
  return `<!-- livespec prompts v${PROMPT_SET_VERSION} · role: ${role}${personaPart} -->`;
}
