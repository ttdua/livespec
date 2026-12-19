import { describe, expect, test } from "bun:test";
import { answersRequest } from "./fake-acp-agent.ts";

const line = (m: unknown) => `${JSON.stringify(m)}\n`;

describe("answersRequest", () => {
  test("matches the response with the id", () => {
    expect(answersRequest(line({ jsonrpc: "2.0", id: 4, result: {} }), 4)).toBe(true);
  });
  test("ignores other ids, requests with that id and non-JSON", () => {
    expect(answersRequest(line({ id: 5, result: {} }), 4)).toBe(false);
    expect(answersRequest(line({ id: 4, method: "x" }), 4)).toBe(false);
    expect(answersRequest("not json\n", 4)).toBe(false);
  });
  test("finds the response among several lines", () => {
    const chunk = line({ method: "session/update" }) + line({ id: "a", result: {} });
    expect(answersRequest(chunk, "a")).toBe(true);
  });
});
