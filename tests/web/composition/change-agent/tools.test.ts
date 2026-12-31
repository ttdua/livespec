import { afterEach, describe, expect, test } from "bun:test";
import { recordingLogger } from "@livespec/mcp/testing";
import {
  ChangesToken,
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

  test("Pinned pack is missing", async () => {
    const logger = recordingLogger();
    const w = await harness.briefed({ logger });
    const changes = w.app.resolve(ChangesToken);
    const before = await changes.timeline(w.changeId);
    await w.app.resolve(StoreToken).deleteFrom("workflow_pack_version").execute();
    const result = await call(w, "report_progress", { text: "step", mark: "progress" });
    expect(result).toMatchObject({ outcome: "error" });
    expect(logger.logs).toContainEqual(
      expect.objectContaining({
        level: "error",
        fields: expect.objectContaining({ tool: "report_progress" }),
      }),
    );
    expect(await changes.timeline(w.changeId)).toEqual(before);
  });

  test("the app registers the main agent tools for main sessions only", async () => {
    const w = await harness.started();
    const registry = w.app.resolve(ToolRegistryToken);
    const names = (role: "main" | "shaping") => registry.list(role).map((t) => t.name);
    expect(names("main")).toHaveLength(12);
    expect(names("shaping")).not.toContain("edit_spec_delta");
  });
});
