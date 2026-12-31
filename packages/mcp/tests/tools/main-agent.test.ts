import { describe, expect, test } from "bun:test";
import { MAIN_AGENT_TOOLS } from "../../src/domain/change-tools.ts";
import { SHAPING_AGENT_TOOLS } from "../../src/domain/shaping-tools.ts";
import { createToolRegistry } from "../../src/services/registry.ts";
import { createMainAgentTools } from "../../src/tools/main-agent.ts";
import { createInMemoryMainAgentPorts } from "../testing/change-ports.ts";
import { C1, SH, setup, shapingBinding, VALID_ARGS } from "./main-agent-setup.ts";

const READ_TOOLS = ["get_status", "read_item", "search_project", "read_forge"];

describe("Main agent tool set", () => {
  test("Main sessions list their tools", () => {
    const { listed } = setup();
    expect(listed("main").toSorted()).toEqual([...READ_TOOLS, ...MAIN_AGENT_TOOLS].toSorted());
    expect(listed("shaping").toSorted()).toEqual(
      [...READ_TOOLS, ...SHAPING_AGENT_TOOLS].toSorted(),
    );
  });

  test("Each role calls its own tool of a shared name", async () => {
    const s = setup();
    await s.call("ask_question", VALID_ARGS.ask_question, shapingBinding);
    await s.call("ask_question", VALID_ARGS.ask_question);
    expect(s.shaping.calls.questions.map((q) => q.shapingId)).toEqual([SH]);
    expect(s.ports.calls.questions.map((q) => q.by.changeId)).toEqual([C1]);
  });

  test("No main agent tool takes a decision", () => {
    const registry = createToolRegistry();
    const tools = createMainAgentTools(createInMemoryMainAgentPorts());
    expect(tools.map((t) => t.name).toSorted()).toEqual([...MAIN_AGENT_TOOLS].toSorted());
    for (const tool of tools) expect(() => registry.register(tool)).not.toThrow();
    expect(tools.flatMap((t) => t.roles)).toEqual(tools.map(() => "main"));
  });

  test("rejects scope keys", async () => {
    const s = setup();
    for (const name of MAIN_AGENT_TOOLS) {
      const r = await s.call(name, { ...VALID_ARGS[name], changeId: "c2" });
      expect({ name, outcome: r.outcome }).toEqual({ name, outcome: "invalid" });
    }
    expect(s.writes()).toBe(0);
  });
});
