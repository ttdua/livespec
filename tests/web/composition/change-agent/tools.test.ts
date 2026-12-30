import { afterEach, describe, expect, test } from "bun:test";
import {
  StoreToken,
  ToolRegistryToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { agentHarness, call } from "./support.ts";

const harness = agentHarness();
afterEach(() => harness.cleanUp());

describe("Main agent tools in the app", () => {
  test("Main agent calls are audited without their arguments", async () => {
    const w = await harness.started();
    const result = await call(w, "write_change_document", { problem: "Burst traffic" });
    expect(result).toMatchObject({ outcome: "ok" });
    const records = await w.app
      .resolve(StoreToken)
      .selectFrom("mcp_tool_calls")
      .selectAll()
      .execute();
    expect(records).toMatchObject([
      { tool: "write_change_document", session_id: w.s1, outcome: "ok" },
    ]);
    expect(JSON.stringify(records)).not.toContain("Burst traffic");
  });

  test("the app registers the main agent tools for main sessions only", async () => {
    const w = await harness.started();
    const registry = w.app.resolve(ToolRegistryToken);
    const names = (role: "main" | "shaping") => registry.list(role).map((t) => t.name);
    expect(names("main")).toHaveLength(12);
    expect(names("shaping")).not.toContain("edit_spec_delta");
  });
});
