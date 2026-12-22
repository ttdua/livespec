import { expect, test } from "bun:test";
import { decodeCursor, encodeCursor, pageLimit } from "../../src/domain/cursor.ts";

test("cursor round trip", () => {
  for (const seq of [1, 11, 12345]) {
    const r = decodeCursor(encodeCursor(seq));
    expect(r.ok && r.value).toBe(seq);
  }
});

test("Bad cursor and limit", () => {
  for (const bad of ["%%%", "", "AAAA", btoa("seq:0"), btoa("seq:1 ")]) {
    const r = decodeCursor(bad);
    expect(!r.ok && r.error.code).toBe("invalid-cursor");
  }
  for (const bad of [0, 101, 1.5, Number.NaN]) {
    const r = pageLimit(bad);
    expect(!r.ok && r.error.code).toBe("invalid-page");
  }
  const defaults = pageLimit(undefined);
  expect(defaults.ok && defaults.value).toBe(50);
  expect(pageLimit(100).ok && pageLimit(1).ok).toBe(true);
});
