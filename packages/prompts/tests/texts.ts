import { PHASE_KINDS, SESSION_ROLES } from "@livespec/contracts";
import { SKILL_MD as IMPLEMENTING } from "../src/core-skills/implementing.ts";
import { SKILL_MD as REVIEWING } from "../src/core-skills/reviewing.ts";
import { SKILL_MD as ROUTING } from "../src/core-skills/routing.ts";
import { SKILL_MD as SCOUTING } from "../src/core-skills/scouting.ts";
import { SKILL_MD as SHAPING } from "../src/core-skills/shaping.ts";
import { SKILL_MD as VERIFYING } from "../src/core-skills/verifying.ts";
import { SKILL_MD as WORKING } from "../src/core-skills/working.ts";
import { LABELS } from "../src/labels.ts";
import { PHASE_ASKS, PHASE_OUTPUTS, SHARED_RULES } from "../src/phase/phase-texts.ts";
import { COMMIT_RULE, PACK_RULE, PROTOCOL } from "../src/role/protocol.ts";
import { PERSONA_SECTIONS, REVIEWER_PERSONAS, ROLE_SECTIONS } from "../src/role/roles.ts";

/**
 * Every shipped text, in a fixed order, as `[name, text]`. The fingerprint test hashes this list,
 * so adding, removing or reordering an entry changes the recorded fingerprint.
 */
export const SHIPPED_TEXTS: readonly (readonly [name: string, text: string])[] = [
  ["protocol", PROTOCOL],
  ["commit-rule", COMMIT_RULE],
  ["pack-rule", PACK_RULE],
  ["shared-rules", SHARED_RULES],
  ...SESSION_ROLES.map((r) => [`role:${r}`, ROLE_SECTIONS[r]] as const),
  ...REVIEWER_PERSONAS.map((p) => [`persona:${p}`, PERSONA_SECTIONS[p]] as const),
  ...PHASE_KINDS.map((k) => [`asks:${k}`, PHASE_ASKS[k]] as const),
  ...PHASE_KINDS.map((k) => [`outputs:${k}`, PHASE_OUTPUTS[k]] as const),
  ["core-skill:livespec-routing", ROUTING],
  ["core-skill:livespec-shaping", SHAPING],
  ["core-skill:livespec-working", WORKING],
  ["core-skill:livespec-scouting", SCOUTING],
  ["core-skill:livespec-implementing", IMPLEMENTING],
  ["core-skill:livespec-reviewing", REVIEWING],
  ["core-skill:livespec-verifying", VERIFYING],
  ...Object.entries(LABELS).map(([k, v]) => [`label:${k}`, v] as const),
];
