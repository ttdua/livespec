import { describe, expect, test } from "bun:test";
import {
  isTextTarget,
  matches,
  parseKeySpec,
  ShortcutTable,
  type KeyboardEventLike,
} from "../../../apps/web/src/lib/shared/utils/shortcuts.ts";

function ev(key: string, init: Partial<KeyboardEventLike> = {}): KeyboardEventLike {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    ...init,
  };
}

const target = (stub: object): EventTarget => Object.assign(new EventTarget(), stub);

describe("matches", () => {
  test("plain key matches without modifiers only", () => {
    const spec = parseKeySpec("r", false);
    expect(matches(spec, ev("r"))).toBe(true);
    expect(matches(spec, ev("r", { ctrlKey: true }))).toBe(false);
  });

  test("mod is meta on mac and ctrl elsewhere", () => {
    expect(matches(parseKeySpec("mod+k", true), ev("k", { metaKey: true }))).toBe(true);
    expect(matches(parseKeySpec("mod+k", true), ev("k", { ctrlKey: true }))).toBe(false);
    expect(matches(parseKeySpec("mod+k", false), ev("k", { ctrlKey: true }))).toBe(true);
    expect(matches(parseKeySpec("mod+k", false), ev("k", { metaKey: true }))).toBe(false);
  });

  test("shift+? matches a shifted question mark", () => {
    expect(matches(parseKeySpec("shift+?", false), ev("?", { shiftKey: true }))).toBe(true);
    expect(matches(parseKeySpec("shift+?", false), ev("?"))).toBe(false);
  });
});

describe("isTextTarget", () => {
  test("text-like targets", () => {
    expect(isTextTarget(target({ tagName: "INPUT", type: "text" }))).toBe(true);
    expect(isTextTarget(target({ tagName: "TEXTAREA" }))).toBe(true);
    expect(isTextTarget(target({ isContentEditable: true }))).toBe(true);
  });

  test("non-text targets", () => {
    expect(isTextTarget(target({ tagName: "INPUT", type: "checkbox" }))).toBe(false);
    expect(isTextTarget(target({ tagName: "BUTTON" }))).toBe(false);
    expect(isTextTarget(null)).toBe(false);
  });
});

describe("ShortcutTable", () => {
  test("duplicate binding throws", () => {
    const table = new ShortcutTable(false);
    table.add("s1", "r", () => {});
    expect(() => table.add("s1", "r", () => {})).toThrow();
  });

  test("unbind frees the binding", () => {
    const table = new ShortcutTable(false);
    const off = table.add("s1", "r", () => {});
    off();
    expect(() => table.add("s1", "r", () => {})).not.toThrow();
  });

  test("top scope only, global always", () => {
    const table = new ShortcutTable(false);
    const ran: string[] = [];
    table.add("d1", "r", () => ran.push("d1"));
    table.add("d2", "r", () => ran.push("d2"));
    table.add("global", "g", () => ran.push("g"));
    expect(table.dispatch(ev("r"), "d2")).toBe(true);
    expect(table.dispatch(ev("g"), "d2")).toBe(true);
    expect(table.dispatch(ev("x"), "d2")).toBe(false);
    expect(ran).toEqual(["d2", "g"]);
  });

  test("text target ignores plain keys but not mod or Escape", () => {
    const table = new ShortcutTable(false);
    const ran: string[] = [];
    table.add("global", "r", () => ran.push("r"));
    table.add("global", "mod+k", () => ran.push("k"));
    table.add("global", "esc", () => ran.push("esc"));
    const textArea = target({ tagName: "TEXTAREA" });
    expect(table.dispatch(ev("r", { target: textArea }), null)).toBe(false);
    expect(table.dispatch(ev("k", { ctrlKey: true, target: textArea }), null)).toBe(true);
    expect(table.dispatch(ev("Escape", { target: textArea }), null)).toBe(true);
    expect(ran).toEqual(["k", "esc"]);
  });
});

describe("ShortcutTable.activeScopeMark", () => {
  test("names the scope only while it has a binding", () => {
    const table = new ShortcutTable(false);
    expect(table.activeScopeMark("fixture:a")).toBeUndefined();
    const unbind = table.add("fixture:a", "r", () => {});
    expect(table.activeScopeMark("fixture:a")).toBe("fixture:a");
    unbind();
    expect(table.activeScopeMark("fixture:a")).toBeUndefined();
  });

  test("no top scope has no mark", () => {
    const table = new ShortcutTable(false);
    table.add("global", "r", () => {});
    expect(table.activeScopeMark(null)).toBeUndefined();
  });

  test("names the remaining top scope when bindings exist in both", () => {
    const table = new ShortcutTable(false);
    table.add("fixture:a", "r", () => {});
    table.add("fixture:b", "r", () => {});
    expect(table.activeScopeMark("fixture:b")).toBe("fixture:b");
    expect(table.activeScopeMark("fixture:a")).toBe("fixture:a");
  });
});
