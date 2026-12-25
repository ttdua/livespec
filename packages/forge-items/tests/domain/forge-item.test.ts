import type { ForgeItem } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import { applyRead, isDue } from "../../src/domain/forge-item.ts";

const AT = new Date("2027-01-06T10:00:00Z");
const LATER = new Date("2027-01-06T10:05:00Z");

const read: ForgeItem = {
  number: 12,
  kind: "issue",
  title: "Rate limit bug",
  body: "It fails",
  state: "open",
  url: "https://forge.test/o/r/issues/12",
};

const first = () => applyRead(undefined, read, AT).copy;

describe("applyRead", () => {
  test("a first read gives version 1 and counts as changed", () => {
    expect(applyRead(undefined, read, AT)).toEqual({
      copy: {
        kind: "issue",
        number: 12,
        title: "Rate limit bug",
        body: "It fails",
        state: "open",
        version: 1,
        readAt: AT,
      },
      changed: true,
    });
  });

  test("an equal read keeps the version and moves the read time", () => {
    expect(applyRead(first(), read, LATER)).toEqual({
      copy: { ...first(), readAt: LATER },
      changed: false,
    });
  });

  const differences: [string, Partial<ForgeItem>][] = [
    ["kind", { kind: "pull-request" }],
    ["title", { title: "Other" }],
    ["body", { body: "Other" }],
    ["state", { state: "closed" }],
  ];
  test.each(differences)("a different %s raises the version by 1", (_name, patch) => {
    const next = applyRead(first(), { ...read, ...patch }, LATER);
    expect(next.changed).toBe(true);
    expect(next.copy).toMatchObject({ ...patch, version: 2, readAt: LATER });
  });
});

describe("isDue", () => {
  const at = (ms: number) => new Date(AT.getTime() + ms);

  test("is false 59 999 ms after the read", () => {
    expect(isDue(AT, at(59_999))).toBe(false);
  });
  test("is true 60 000 ms after the read", () => {
    expect(isDue(AT, at(60_000))).toBe(true);
  });
  test("is true for an item never read", () => {
    expect(isDue(undefined, AT)).toBe(true);
  });
});
