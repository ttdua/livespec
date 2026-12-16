import { CORE_SKILLS, coreSkillName, renderRolePrompt } from "@livespec/prompts";

/** Where the role prompt says the routing skill lives; the orchestrator gets its text in the prompt instead. */
export const ROUTING_SKILL_PATH = "/livespec/skills/livespec-routing/SKILL.md";

export type OrchestratorPrompt = Readonly<{ role: string; skill: string }>;

function routingSkillText(): string {
  const name = coreSkillName("orchestrator");
  const file = CORE_SKILLS.find((s) => s.name === name)?.files.find((f) => f.path === "SKILL.md");
  if (file === undefined) throw new Error(`core skill ${name} has no SKILL.md`);
  return new TextDecoder().decode(file.bytes);
}

/**
 * The orchestrator role prompt and the `livespec-routing` skill text, which the model cannot read
 * itself (it has no read tool). Both inputs are fixed texts, so a failure is a defect.
 */
export function orchestratorPrompt(): OrchestratorPrompt {
  const role = renderRolePrompt({ role: "orchestrator", coreSkillPath: ROUTING_SKILL_PATH });
  if (!role.ok) throw new Error("orchestrator role prompt refused");
  return { role: role.value, skill: routingSkillText() };
}
