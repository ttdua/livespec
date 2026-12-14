// Answers recorded from claude-agent-acp 2026-12-14: initialize, session/new, a prompt.
import type { FakeAcpScenario } from "../fake-agent.ts";

/** The claude-agent-acp scenario; the working directory is unused (no permission is asked). */
export const claudeFixture = (): Partial<FakeAcpScenario> => ({
  agentInfo: { name: "@agentclientprotocol/claude-agent-acp" },
  capabilities: { steering: true, loadSession: true, resume: true, close: true, mcpHttp: true },
  configOptions: [
    {
      id: "model",
      category: "model",
      current: "default",
      values: ["default", "opus", "sonnet", "haiku"],
    },
    {
      id: "effort",
      category: "thought_level",
      current: "default",
      values: ["default", "low", "medium", "high", "xhigh", "max"],
    },
  ],
  modes: {
    current: "auto",
    available: ["default", "acceptEdits", "plan", "auto", "bypassPermissions"],
  },
  defaultTurn: {
    usage: { inputTokens: 1200, outputTokens: 40, cachedReadTokens: 1000 },
  },
});
