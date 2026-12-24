import { describe, expect, test } from "bun:test";
import {
  chipView,
  forgeChipView,
  forgeNumber,
} from "../../../apps/web/src/lib/features/references/domain/chip-view.ts";

describe("chipView", () => {
  const current = {
    status: "changed",
    kind: "change",
    title: "per-ip-cap",
    path: "src/limits",
    state: "build",
    open: true,
    referencedVersion: 3,
    version: 5,
  } as const;
  test("Chip shows title and state", () => {
    expect(chipView("cap", current, true)).toEqual({
      title: "per-ip-cap",
      kind: "change",
      state: "build",
      marks: ["changed"],
      path: "src/limits",
      clickable: true,
    });
  });
  test("a current item has no mark and no empty path", () => {
    const view = chipView("cap", { ...current, status: "current", path: "" }, false);
    expect(view.marks).toEqual([]);
    expect(view.path).toBeUndefined();
    expect(view.clickable).toBe(false);
  });
  test("Item not in the index", () => {
    const view = chipView("cap", { status: "missing", referencedVersion: 3 }, true);
    expect(view.title).toBe("cap");
    expect(view.marks).toEqual(["not found"]);
  });
  test("unresolved shows the stored label", () => {
    expect(chipView("cap", undefined, false)).toMatchObject({ title: "cap", marks: [] });
  });
});

describe("forgeChipView", () => {
  const url = "https://github.com/o/r/pull/30";
  const known = (number: number, kind: "issue" | "pull-request", title: string, state: string) =>
    ({ status: "known", number, kind, title, state, url, due: false }) as const;
  test("Open pull request chip", () => {
    const view = known(30, "pull-request", "Add Retry-After header", "open");
    expect(forgeChipView("#30 old", view, "30", "pull-request")).toEqual({
      number: "#30",
      kindLabel: "PR",
      title: "Add Retry-After header",
      state: "open",
      href: url,
    });
  });
  test("Closed issue chip", () => {
    const view = known(7, "issue", "Old crash", "closed");
    expect(forgeChipView("#7 Old bug", view, "7", "issue")).toMatchObject({
      number: "#7",
      kindLabel: "issue",
      title: "Old crash",
      state: "closed",
    });
  });
  test("Merged pull request chip", () => {
    const view = known(12, "pull-request", "Cap", "merged");
    expect(forgeChipView("#12 Cap", view, "12", "pull-request").state).toBe("merged");
  });
  test("Unknown forge item", () => {
    const view = { status: "missing", number: 999, kind: "issue", url, due: false } as const;
    expect(forgeChipView("#999 Ghost", view, "999", "issue")).toMatchObject({
      title: "Ghost",
      state: "not found",
      href: url,
    });
  });
  test("Forge unreachable", () => {
    const view = { status: "unread", number: 12, kind: "issue", url, due: true } as const;
    expect(forgeChipView("#12 Bug", view, "12", "issue")).toMatchObject({
      title: "Bug",
      state: "",
      href: url,
    });
  });
  test("unresolved has no link", () => {
    expect(forgeChipView("#12 Bug", undefined, "12", "issue").href).toBeUndefined();
  });
});

describe("forgeNumber", () => {
  test("accepts a positive integer id of at most 9 digits", () => {
    expect(forgeNumber("30")).toBe(30);
    expect(forgeNumber("999999999")).toBe(999_999_999);
  });
  test("rejects ids that name no forge item", () => {
    for (const id of ["", "abc", "0", "-3", "1.5", "NaN", " 30", "1e3", "030", "1234567890"]) {
      expect(forgeNumber(id)).toBeUndefined();
    }
  });
});

describe("chipView without version tracking", () => {
  const changed = {
    status: "changed",
    kind: "change",
    title: "t",
    path: "",
    state: "build",
    open: true,
    referencedVersion: 1,
    version: 4,
  } as const;
  test("a system-built chip never shows the changed mark", () => {
    expect(chipView("t", changed, true).marks).toEqual(["changed"]);
    expect(chipView("t", changed, true, false).marks).toEqual([]);
  });
  test("not found still shows", () => {
    expect(chipView("t", { status: "missing", referencedVersion: 1 }, true, false).marks).toEqual([
      "not found",
    ]);
  });
});
