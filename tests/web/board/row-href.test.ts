import { describe, expect, test } from "bun:test";
import { openOnPlainClick } from "../../../apps/web/src/lib/features/board/domain/link-click.ts";
import { rowHref } from "../../../apps/web/src/lib/features/board/domain/row-href.ts";

describe("rowHref", () => {
  test("a change row links to the Changes view with its dialog open", () => {
    expect(rowHref("p1", { kind: "change", id: "c1" })).toBe("/projects/p1?d=change:c1");
  });
  test("a Shaping row links to the Shapings view with its dialog open", () => {
    expect(rowHref("p1", { kind: "shaping", id: "s1" })).toBe("/projects/p1/shapings?d=shaping:s1");
  });
});

describe("openOnPlainClick", () => {
  const click = (over: Partial<MouseEvent> = {}) => {
    const seen = { prevented: false, opened: false };
    const event = {
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      defaultPrevented: false,
      preventDefault: () => {
        seen.prevented = true;
      },
      ...over,
    };
    openOnPlainClick(event, () => {
      seen.opened = true;
    });
    return seen;
  };

  test("a plain left click opens the dialog instead of navigating", () => {
    expect(click()).toEqual({ prevented: true, opened: true });
  });
  test.each([
    { button: 1 },
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { defaultPrevented: true },
  ])("%o keeps the browser's behaviour", (over) => {
    expect(click(over)).toEqual({ prevented: false, opened: false });
  });
});
