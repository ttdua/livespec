import { describe, expect, test } from "bun:test";
import { parseJson } from "../../src/parse-json.ts";
import { messageOf } from "../../src/rest/json.ts";
import { nextLink } from "../../src/rest/links.ts";
import { summarise } from "../../src/rest/summary.ts";

describe("parseJson", () => {
  test("empty text is an undefined value", () => {
    expect(parseJson("")).toEqual({ ok: true, value: undefined });
  });
  test("invalid JSON is not ok", () => {
    expect(parseJson("{")).toEqual({ ok: false });
  });
});

describe("messageOf", () => {
  test("reads the message field", () => {
    expect(messageOf('{"message":"m"}')).toBe("m");
  });
  test("falls back without a message", () => {
    expect(messageOf("x")).toBe("no message");
  });
});

describe("nextLink", () => {
  test("picks rel=next", () => {
    const headers = new Headers({
      link: '<https://a/x?page=2>; rel="next", <https://a/x?page=5>; rel="last"',
    });
    expect(nextLink(headers)).toBe("https://a/x?page=2");
  });
  test("is undefined without a link header", () => {
    expect(nextLink(new Headers())).toBeUndefined();
  });
});

describe("summarise", () => {
  const check = (state: "success" | "pending" | "failure") => ({ name: "c", state });
  test("none without checks", () => {
    expect(summarise([])).toEqual({ state: "none", checks: [] });
  });
  test("failure beats pending beats success", () => {
    expect(summarise([check("success"), check("pending")]).state).toBe("pending");
    expect(summarise([check("failure"), check("pending")]).state).toBe("failure");
    expect(summarise([check("success")]).state).toBe("success");
  });
});
