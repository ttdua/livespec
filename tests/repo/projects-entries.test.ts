import { describe, expect, test } from "bun:test";
import { DEFAULT_PROJECT_SETTINGS } from "@livespec/projects";
import { InMemoryRepositories } from "@livespec/projects/fakes";
import { OUTBOX_RETENTION_CHOICES } from "@livespec/projects/retention";

describe("@livespec/projects entries", () => {
  test("root entry is importable", () => {
    expect(DEFAULT_PROJECT_SETTINGS.mode).toBe("standard");
  });
  test("retention entry is importable", () => {
    expect(OUTBOX_RETENTION_CHOICES).toEqual([1, 7, 30]);
  });
  test("fakes entry is importable", () => {
    expect(typeof InMemoryRepositories).toBe("function");
  });
});
