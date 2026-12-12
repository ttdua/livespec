export const PROMPT_SET_VERSION = 1;

export function roleMarker(role: string, persona?: string): string {
  const personaPart = persona === undefined ? "" : ` · persona: ${persona}`;
  return `<!-- livespec prompts v${PROMPT_SET_VERSION} · role: ${role}${personaPart} -->`;
}
