import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createShapingsService } from "@livespec/shapings";
import { setupShapings } from "../../packages/shapings/tests/server/test-support.ts";
import { ROOT, packageJson, readJson, repoFiles } from "./helpers.ts";

const SRC = "packages/shapings/src/";
const FORBIDDEN = ["packs", "changes", "projects", "requests", "mcp", "di"];

describe("@livespec/shapings entries", () => {
  test("root entry is importable", async () => {
    expect(await import("@livespec/shapings")).toBeDefined();
  });
  test("review entry is importable", async () => {
    expect(Object.keys(await import("@livespec/shapings/review")).toSorted()).toEqual([
      "approveInUnit",
      "requestChangesInUnit",
      "shapingVersionInUnit",
    ]);
  });
  test("proposal entry is importable", async () => {
    expect(Object.keys(await import("@livespec/shapings/proposal")).toSorted()).toEqual([
      "applyProposal",
      "approvalOrder",
      "editBrief",
      "proposalComments",
      "proposedTarget",
    ]);
  });
  test("proposal entry reaches neither kysely nor the store", async () => {
    const built = await Bun.build({
      entrypoints: [resolve(ROOT, "packages/shapings/src/proposal/index.ts")],
      target: "bun",
      metafile: true,
    });
    const inputs = Object.keys(built.metafile?.inputs ?? {});
    expect(inputs.some((p) => p.endsWith("packages/shapings/src/domain/proposal.ts"))).toBe(true);
    expect(inputs.filter((p) => p.includes("node_modules/kysely/"))).toEqual([]);
    expect(inputs.filter((p) => p.includes("packages/store/"))).toEqual([]);
  });
  test("the service neither approves nor requests changes", async () => {
    const h = await setupShapings();
    try {
      const commands = Object.keys(createShapingsService(h.deps));
      expect(commands).toContain("decline");
      expect(commands).not.toContain("approve");
      expect(commands).not.toContain("requestChanges");
    } finally {
      await h.dispose();
    }
  });
  test("fakes entry is importable", async () => {
    expect(await import("@livespec/shapings/fakes")).toBeDefined();
  });
  test("testing entry is importable", async () => {
    expect(await import("@livespec/shapings/testing")).toBeDefined();
  });
  test("runtime dependencies are the four allowed", async () => {
    const pkg = await readJson("packages/shapings/package.json", packageJson);
    expect(Object.keys(pkg.dependencies ?? {}).toSorted()).toEqual([
      "@livespec/contracts",
      "@livespec/references",
      "@livespec/store",
      "kysely",
    ]);
    expect(pkg.dependencies?.["kysely"]).toBe("0.29.9");
    expect(pkg.devDependencies).toEqual({ "@livespec/packs": "workspace:*" });
  });
  test("no non-test source imports a forbidden package", async () => {
    const offenders: string[] = [];
    const re = new RegExp(`["']@livespec/(${FORBIDDEN.join("|")})(["'/])`);
    for (const path of await repoFiles([`${SRC}**/*.ts`])) {
      if (path.endsWith(".test.ts")) continue;
      const text = await Bun.file(resolve(ROOT, path)).text();
      if (re.test(text)) offenders.push(path);
    }
    expect(offenders).toEqual([]);
  });
});
