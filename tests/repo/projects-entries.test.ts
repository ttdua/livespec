import { describe, expect, test } from "bun:test";
import { DEFAULT_PROJECT_SETTINGS } from "@livespec/projects";
import { InMemoryRepositories } from "@livespec/projects/fakes";

describe("@livespec/projects entries", () => {
  test("root entry is importable", () => {
    expect(DEFAULT_PROJECT_SETTINGS.mode).toBe("standard");
  });
  test("fakes entry is importable", () => {
    expect(typeof InMemoryRepositories).toBe("function");
  });
});
