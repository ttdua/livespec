import {
  defineExtension,
  section,
  type Extension,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import type { OrchestratorPrompt } from "./prompt.ts";

export const EXTENSION_NAME = "livespec-orchestrator";

/**
 * The only extension the harness installs: the role prompt, the routing skill text and the
 * livespec tools. Both sections are fixed texts, so provider prompt caches stay warm.
 */
export function livespecExtension(input: {
  prompt: OrchestratorPrompt;
  tools: readonly ToolRegistration[];
}): Extension {
  const { prompt, tools } = input;
  return defineExtension({
    name: EXTENSION_NAME,
    sections: [
      section("livespec-role", () => prompt.role, { tag: false }),
      section("livespec-routing-skill", () => prompt.skill),
    ],
    tools,
  });
}
