import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  formatSpecDialogId,
  parseSpecDialogId,
} from "../../../apps/web/src/lib/features/specs/domain.ts";

describe("spec dialog id", () => {
  test("splits at the first ~", () => {
    expect(parseSpecDialogId("p1~d1")).toEqual({
      projectId: idOf("project", "p1"),
      docId: idOf("doc", "d1"),
    });
    expect(parseSpecDialogId("p1~d~1")?.docId).toBe(idOf("doc", "d~1"));
  });

  test("refuses a missing separator, an empty part or an invalid part", () => {
    expect(parseSpecDialogId("p1d1")).toBeNull();
    expect(parseSpecDialogId("~d1")).toBeNull();
    expect(parseSpecDialogId("p1~")).toBeNull();
    expect(parseSpecDialogId("p 1~d1")).toBeNull();
    expect(parseSpecDialogId("p1~d 1")).toBeNull();
  });

  test("format then parse round-trips", () => {
    const projectId = idOf("project", "p1");
    const docId = idOf("doc", "d1");
    expect(parseSpecDialogId(formatSpecDialogId(projectId, docId))).toEqual({ projectId, docId });
  });

  test("a project id containing ~ cannot be formatted", () => {
    expect(() => formatSpecDialogId(idOf("project", "p~1"), idOf("doc", "d1"))).toThrow();
  });
});
