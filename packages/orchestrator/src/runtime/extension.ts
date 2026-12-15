import {
  defineExtension,
  section,
  type AnyTask,
  type Extension,
  type HookRegistration,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import type { OrchestratorPrompt } from "./prompt.ts";

export const EXTENSION_NAME = "livespec-orchestrator";

/**
 * The only extension the harness installs: the role prompt, the routing skill text, the
 * livespec tools, and the routing hooks with their tasks. Both sections are fixed texts, so
 * provider prompt caches stay warm.
 */
export function livespecExtension(input: {
  prompt: OrchestratorPrompt;
  tools: readonly ToolRegistration[];
  hooks?: readonly HookRegistration[];
  tasks?: readonly AnyTask[];
}): Extension {
  const { prompt, tools, hooks = [], tasks = [] } = input;
  return defineExtension({
    name: EXTENSION_NAME,
    sections: [
      section("livespec-role", () => prompt.role, { tag: false }),
      section("livespec-routing-skill", () => prompt.skill),
    ],
    tools,
    hooks,
    tasks,
  });
}
