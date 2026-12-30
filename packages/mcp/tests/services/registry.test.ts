import { describe, expect, test } from "bun:test";
import { ok } from "@livespec/contracts";
import * as v from "valibot";
import { defineTool, type AnyTool, type ToolArgs } from "../../src/domain/tool.ts";
import { createToolRegistry, ToolRegistrationError } from "../../src/services/registry.ts";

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

  test("Duplicate name is refused", () => {
    const r = createToolRegistry();
    r.register(make({ name: "report_progress", description: "first", roles: ["shaping", "main"] }));
    try {
      r.register(make({ name: "report_progress", description: "second" }));
      throw new Error("expected failure");
    } catch (e) {
      expect(e).toBeInstanceOf(ToolRegistrationError);
      if (!(e instanceof ToolRegistrationError)) throw e;
      expect(e.tool).toBe("report_progress");
    }
    expect(r.get("main", "report_progress")?.description).toBe("first");
    expect(r.get("shaping", "report_progress")?.description).toBe("first");
  });

  test("a tool refused for one of its roles is added for none", () => {
    const r = createToolRegistry();
    r.register(make({ name: "report_progress" }));
    expect(() => r.register(make({ name: "report_progress", roles: ["shaping", "main"] }))).toThrow(
      ToolRegistrationError,
    );
    expect(r.list("shaping")).toEqual([]);
  });

  test("Same name for another role", () => {
    const r = createToolRegistry();
    r.register(make({ name: "ask_question", description: "shaping", roles: ["shaping"] }));
    r.register(make({ name: "ask_question", description: "main" }));
    for (const role of ["shaping", "main"] as const) {
      expect(r.list(role).map((t) => t.description)).toEqual([role]);
      expect(r.get(role, "ask_question")?.description).toBe(role);
    }
    expect(r.get("scout", "ask_question")).toBeUndefined();
  });

  test("invalid registrations are refused", () => {
    const cases: [AnyTool, string | undefined][] = [
      [make({ name: "Report-Progress" }), undefined],
      [make({ name: "x", roles: [] }), undefined],
      // @ts-expect-error deliberately not a session role
      [make({ name: "y", roles: ["admin"] }), undefined],
      // @ts-expect-error deliberately not an object schema
      [make({ name: "z", args: v.string() }), undefined],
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
      if (reason !== undefined) expect(e.reason).toBe(reason);
    }
  });

  test("Loose argument schemas are refused", () => {
    const loose = (schema: unknown) => make({ name: "loose", args: schema as ToolArgs });
    const cases: [unknown, string][] = [
      [v.looseObject({ text: v.string() }), "args must refuse unknown keys at "],
      [v.object({ text: v.string() }), "args must refuse unknown keys at "],
      [
        v.strictObject({ items: v.array(v.object({ text: v.string() })) }),
        "args must refuse unknown keys at properties.items.items",
      ],
      [
        v.strictObject({
          a: v.variant("kind", [
            v.strictObject({ kind: v.literal("x") }),
            v.object({ kind: v.literal("y") }),
          ]),
        }),
        "args must refuse unknown keys at properties.a",
      ],
    ];
    for (const [schema, reason] of cases) {
      const r = createToolRegistry();
      const tool = loose(schema);
      try {
        r.register(tool);
        throw new Error("expected failure");
      } catch (e) {
        expect(e).toBeInstanceOf(ToolRegistrationError);
        if (!(e instanceof ToolRegistrationError)) throw e;
        expect(e.tool).toBe("loose");
        expect(e.reason).toBe(reason);
      }
      expect(r.list("main")).toEqual([]);
    }
  });

  test("get does not reach Object.prototype", () => {
    const r = createToolRegistry();
    for (const n of ["constructor", "__proto__", "toString"])
      expect(r.get("main", n)).toBeUndefined();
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
