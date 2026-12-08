import { describe, expect, test } from "bun:test";
import { ok } from "@livespec/contracts";
import * as v from "valibot";
import { defineTool, type AnyTool, type ToolArgs } from "../domain/tool.ts";
import { createToolRegistry, ToolRegistrationError } from "./registry.ts";

const make = (over: Partial<AnyTool> & { name: string }): AnyTool =>
  defineTool({
    description: "d",
    roles: ["main"],
    args: v.strictObject({}),
    run: async () => ok(null),
    ...over,
  });

const refusal = (tool: AnyTool): ToolRegistrationError => {
  try {
    createToolRegistry().register(tool);
  } catch (e) {
    if (e instanceof ToolRegistrationError) return e;
    throw e;
  }
  throw new Error("expected registration to fail");
};

describe("createToolRegistry", () => {
  test("lists tools for a role with a JSON Schema", () => {
    const r = createToolRegistry();
    r.register(
      make({
        name: "report_progress",
        description: "Report progress",
        roles: ["shaping", "main"],
        args: v.strictObject({ text: v.string() }),
      }),
    );
    expect(r.list("shaping")).toEqual([
      {
        name: "report_progress",
        description: "Report progress",
        inputSchema: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"],
          additionalProperties: false,
        },
      },
    ]);
    expect(r.list("scout")).toEqual([]);
  });

  test("duplicate registration is refused and keeps the first tool", () => {
    const r = createToolRegistry();
    r.register(make({ name: "report_progress", description: "first" }));
    try {
      r.register(make({ name: "report_progress", description: "second" }));
      throw new Error("expected failure");
    } catch (e) {
      expect(e).toBeInstanceOf(ToolRegistrationError);
      expect((e as ToolRegistrationError).tool).toBe("report_progress");
    }
    expect(r.get("report_progress")?.description).toBe("first");
  });

  test("invalid registrations are refused", () => {
    const cases: [AnyTool, string | undefined][] = [
      [make({ name: "Report-Progress" }), undefined],
      [make({ name: "x", roles: [] }), undefined],
      [make({ name: "y", roles: ["admin" as never] }), undefined],
      [make({ name: "z", args: v.string() as unknown as ToolArgs }), undefined],
      [
        make({ name: "a", args: v.strictObject({ answer: v.string() }) }),
        "decision parameter answer",
      ],
      [
        make({ name: "b", args: v.strictObject({ projectId: v.string() }) }),
        "scope parameter projectId",
      ],
    ];
    for (const [tool, reason] of cases) {
      const e = refusal(tool);
      expect(e.tool).toBe(tool.name);
      if (reason) expect(e.reason).toBe(reason);
    }
  });

  test("get does not reach Object.prototype", () => {
    const r = createToolRegistry();
    for (const n of ["constructor", "__proto__", "toString"]) expect(r.get(n)).toBeUndefined();
  });

  test("list is ordered by name", () => {
    const r = createToolRegistry();
    r.register(make({ name: "submit_finding", roles: ["reviewer"] }));
    r.register(
      make({
        name: "get_status",
        roles: ["orchestrator", "shaping", "main", "scout", "implementer", "reviewer", "verifier"],
      }),
    );
    expect(r.list("reviewer").map((t) => t.name)).toEqual(["get_status", "submit_finding"]);
    expect(r.list("scout").map((t) => t.name)).toEqual(["get_status"]);
  });
});
