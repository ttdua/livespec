import { describe, expect, test } from "bun:test";
import * as v from "valibot";
import { parseStoredJson, storedId } from "../src/stored";

describe("storedId", () => {
  test("returns a valid id", () => {
    expect(String(storedId("project", "input x", "proj_1"))).toBeString();
  });
  test("throws naming owner and kind on an invalid id", () => {
    expect(() => storedId("project", "input x", "")).toThrow("corrupt input x: invalid project id");
  });
});

describe("parseStoredJson", () => {
  const schema = v.object({ a: v.number() });
  test("returns the parsed value", () => {
    expect(parseStoredJson(schema, '{"a":1}', "row")).toEqual({ a: 1 });
  });
  test("names invalid JSON", () => {
    expect(() => parseStoredJson(schema, "{", "row 1")).toThrow("corrupt row 1: invalid JSON");
  });
  test("names the path of the first issue", () => {
    expect(() => parseStoredJson(schema, '{"a":"x"}', "row 1")).toThrow(/^corrupt row 1: a: /);
  });
  test("omits the path for a root issue", () => {
    expect(() => parseStoredJson(schema, "1", "row 1")).toThrow(/^corrupt row 1: Invalid type/);
  });
});
