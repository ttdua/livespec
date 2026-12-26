import { describe, expect, test } from "bun:test";
import { createToolRegistry } from "@livespec/mcp";
import { setupOrchestrator } from "../../testing/testbed.ts";
import { createOrchestratorTools } from "../../../src/server/tools/index.ts";

describe("orchestrator tools in the registry", () => {
  test("The five tools register and are listed only for role orchestrator", async () => {
    const s = await setupOrchestrator();
    try {
      const registry = createToolRegistry();
      for (const tool of createOrchestratorTools(s.deps)) registry.register(tool);
      expect(registry.list("orchestrator").map((t) => t.name)).toEqual([
        "ask_clarification",
        "post_chat_message",
        "request_scope_decision",
        "route_message",
        "run_user_command",
      ]);
      for (const role of ["main", "reviewer", "shaping"] as const) {
        expect(registry.list(role)).toEqual([]);
      }
    } finally {
      await s.dispose();
    }
  });
});
