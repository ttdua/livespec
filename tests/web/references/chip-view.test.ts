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
  test("a title that holds a chip shows its label", () => {
    const title = "Drop @[cap](ref:change/c1@3)?";
    expect(chipView("ask", { ...current, title }, true).title).toBe("Drop cap?");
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
  test("Open pull request chip", () => {
    expect(
      forgeChipView(
        "#30 old",
        {
          status: "open",
          number: 30,
          kind: "pull-request",
          title: "Add Retry-After header",
          state: "open",
          url,
        },
        "30",
        "pull-request",
      ),
    ).toEqual({
      number: "#30",
      kindLabel: "PR",
      title: "Add Retry-After header",
      state: "open",
      href: url,
    });
  });
  test("Closed issue chip", () => {
    const view = forgeChipView(
      "#7 Old bug",
      { status: "not-open", number: 7, kind: "issue", url },
      "7",
      "issue",
    );
    expect(view).toMatchObject({
      number: "#7",
      kindLabel: "issue",
      title: "Old bug",
      state: "not open",
    });
  });
  test("Forge unreachable", () => {
    const view = forgeChipView(
      "#12 Bug",
      { status: "unavailable", number: 12, kind: "issue", url },
      "12",
      "issue",
    );
    expect(view).toMatchObject({ title: "Bug", state: "", href: url });
  });
  test("unresolved has no link", () => {
    expect(forgeChipView("#12 Bug", undefined, "12", "issue").href).toBeUndefined();
  });
});

describe("forgeNumber", () => {
  test("accepts a positive integer id", () => {
    expect(forgeNumber("30")).toBe(30);
  });
  test("rejects ids that are not a positive integer", () => {
    for (const id of ["", "abc", "0", "-3", "1.5", "NaN", " 30", "1e3", "030"]) {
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
