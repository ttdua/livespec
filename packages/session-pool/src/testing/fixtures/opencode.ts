// Answers recorded from opencode 2026-12-14: initialize, session/new, a permission, a prompt.
import type { FakeAcpScenario } from "../fake-agent.ts";

/** The opencode scenario for a rig whose working directory is `dir`. */
export const opencodeFixture = (dir: string): Partial<FakeAcpScenario> => ({
  agentInfo: { name: "OpenCode" },
  capabilities: { steering: true, loadSession: true, resume: true, close: true, mcpHttp: true },
  configOptions: [
    {
      id: "model",
      category: "model",
      current: "opencode/gpt-6.3-astra",
      values: ["opencode/gpt-6.3-astra", "9router/gpt-6-luna"],
    },
    {
      id: "effort",
      category: "thought_level",
      current: "default",
      values: ["low", "medium", "high", "xhigh", "max", "default"],
    },
    { id: "mode", category: "mode", current: "build", values: ["build", "plan"] },
  ],
  defaultTurn: {
    permissions: [
      {
        title: "hello.txt",
        kind: "edit",
        locations: [`${dir}/hello.txt`],
        options: [
          { id: "once", kind: "allow_once" },
          { id: "always", kind: "allow_always" },
          { id: "reject", kind: "reject_once" },
        ],
      },
    ],
    usage: { inputTokens: 15004, outputTokens: 39, cachedReadTokens: 14720 },
  },
});
