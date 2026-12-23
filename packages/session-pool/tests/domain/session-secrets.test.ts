import { describe, expect, test } from "bun:test";
import type { McpServerSpec } from "@livespec/contracts";
import { sessionSecrets } from "../../src/domain/session-secrets.ts";

const stdio = (env: Record<string, string>): McpServerSpec => ({
  transport: "stdio",
  name: "s",
  command: "c",
  args: [],
  env,
});
const http = (headers?: Record<string, string>): McpServerSpec => ({
  transport: "http",
  name: "h",
  url: "https://example.test",
  ...(headers === undefined ? {} : { headers }),
});

describe("sessionSecrets", () => {
  test("lists a stdio env value", () => {
    expect(sessionSecrets([stdio({ KEY: "s3cret" })])).toEqual(["s3cret"]);
  });

  test("lists a header value whole and without its scheme", () => {
    expect(sessionSecrets([http({ Authorization: "Bearer h3ader" })])).toEqual([
      "Bearer h3ader",
      "h3ader",
    ]);
  });

  test("lists a header value without a scheme once", () => {
    expect(sessionSecrets([http({ "X-Key": "h3ader" })])).toEqual(["h3ader"]);
  });

  test("Empty values are no secrets", () => {
    expect(sessionSecrets([stdio({ A: "" }), http({ B: "" }), http()])).toEqual([]);
  });
});
