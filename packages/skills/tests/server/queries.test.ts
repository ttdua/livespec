import { afterEach, describe, expect, test } from "bun:test";
import { buildLibrary, sessionId, type BuiltLibrary } from "./test-support.ts";

let built: BuiltLibrary | undefined;
afterEach(async () => {
  await built?.dispose();
  built = undefined;
});

describe("queries", () => {
  test("Unknown session", async () => {
    built = await buildLibrary();
    const r = await built.library.deliveryFor(sessionId("never"));
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("listVersions of an unknown name is skill-not-found", async () => {
    built = await buildLibrary();
    const r = await built.library.listVersions("nope");
    expect(!r.ok && r.error.code).toBe("skill-not-found");
  });

  test("lists are empty on a new library", async () => {
    built = await buildLibrary();
    expect(await built.library.listSources()).toEqual([]);
    expect(await built.library.listSkills()).toEqual([]);
  });
});
