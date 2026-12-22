import { afterEach, describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { CORE_SKILLS, renderRolePrompt } from "@livespec/prompts";
import { P1 } from "../testing/testbed.ts";
import { setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";
import { orchestratorPrompt, ROUTING_SKILL_PATH } from "../../src/runtime/prompt.ts";

const routingSkill = (): string => {
  const skill = CORE_SKILLS.find((s) => s.name === "livespec-routing");
  const file = skill?.files.find((f) => f.path === "SKILL.md");
  if (file === undefined) throw new Error("livespec-routing skill missing");
  return new TextDecoder().decode(file.bytes);
};

const rolePrompt = (): string => {
  const rendered = renderRolePrompt({ role: "orchestrator", coreSkillPath: ROUTING_SKILL_PATH });
  if (!rendered.ok) throw new Error("role prompt refused");
  return rendered.value;
};

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

describe("orchestrator prompt", () => {
  test("holds the role prompt and the routing skill text", () => {
    expect(orchestratorPrompt()).toEqual({ role: rolePrompt(), skill: routingSkill() });
  });

  test("Prompt from role prompts", async () => {
    kit = await setupRuntime();
    const conversation = await kit.runtime.conversationFor(P1);
    const agent = await conversation.agent(ctx);
    const rendered: string[] = [];
    for (const s of agent.sections) {
      const text = await s.render(
        {
          conversationId: conversation.id,
          agent,
          env: undefined,
          shown: {},
          read: kit.runtime.harness,
        },
        ctx,
      );
      if (text !== undefined) rendered.push(text);
    }
    const prompt = rendered.join("\n");

    expect(prompt).toContain(rolePrompt());
    expect(prompt).toContain(routingSkill());
  });
});
