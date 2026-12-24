import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { expectedTrailer } from "../../packages/units/src/domain/evidence.ts";
import { packageJson, readJson } from "./helpers.ts";

describe("@livespec/fix-loop entries", () => {
  test("root entry exports the module surface", async () => {
    const mod = await import("@livespec/fix-loop");
    expect(mod.fixLoopMigrations.module).toBe("fixloop");
    expect(typeof mod.sqliteFixLoopRepository).toBe("function");
  });
  test("fakes entry is importable", async () => {
    const fakes = await import("@livespec/fix-loop/fakes");
    expect(typeof fakes.FakeLoopSessions).toBe("function");
  });
  test("testing entry is importable", async () => {
    const testing = await import("@livespec/fix-loop/testing");
    expect(testing.UNIT).toBe(idOf("unit", "u-1"));
  });
  test("the implementer task names the trailer that a finish requires", async () => {
    const { implementerTask } = await import("../../packages/fix-loop/src/server/task-text.ts");
    const { loopUnit } = await import("@livespec/fix-loop/testing");
    const unit = loopUnit({ name: "form" });
    const text = implementerTask({
      changeName: "login",
      unit,
      round: 1,
      findings: [],
      keepsOpen: false,
    });
    expect(text).toContain(expectedTrailer("login", "form"));
  });
  test("runtime dependencies are the six allowed", async () => {
    const pkg = await readJson("packages/fix-loop/package.json", packageJson);
    expect(Object.keys(pkg.dependencies ?? {}).toSorted()).toEqual([
      "@livespec/contracts",
      "@livespec/decider",
      "@livespec/prompts",
      "@livespec/store",
      "kysely",
      "valibot",
    ]);
    expect(pkg.dependencies?.["kysely"]).toBe("0.29.9");
    expect(pkg.dependencies?.["valibot"]).toBe("1.6.0");
  });
});
