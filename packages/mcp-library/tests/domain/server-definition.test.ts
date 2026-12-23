import { describe, expect, test } from "bun:test";
import { validateServer } from "../../src/domain/server-definition.ts";

const stdio = (over: Record<string, unknown> = {}, tOver: Record<string, unknown> = {}) => ({
  name: "docs",
  transport: { kind: "stdio", command: "/usr/local/bin/docs-mcp", args: ["--read-only"], ...tOver },
  variables: ["DOCS_TOKEN"],
  ...over,
});
const http = (url: string, headers: Record<string, string> = {}, variables: string[] = []) => ({
  name: "web",
  transport: { kind: "http", url, headers },
  variables,
});
const fieldOf = (input: unknown) => {
  const r = validateServer(input);
  if (r.ok) return "ok";
  expect(r.error.code).toBe("invalid-server");
  return r.error.details?.field;
};

describe("validateServer", () => {
  test("accepts a valid stdio server", () => {
    const r = validateServer(stdio());
    expect(r.ok && r.value.transport).toEqual({
      kind: "stdio",
      command: "/usr/local/bin/docs-mcp",
      args: ["--read-only"],
    });
  });
  test("refuses relative and empty commands", () => {
    expect(fieldOf(stdio({}, { command: "npx" }))).toBe("command");
    expect(fieldOf(stdio({}, { command: "./bin/x" }))).toBe("command");
    expect(fieldOf(stdio({}, { command: "" }))).toBe("command");
  });
  test("refuses invalid and reserved names", () => {
    for (const name of ["livespec", "Docs", "Code_Review", "-a", "a-", "a--b", "a".repeat(65)]) {
      expect(fieldOf(stdio({ name }))).toBe("name");
    }
  });
  test("refuses bad variable lists", () => {
    expect(fieldOf(stdio({ variables: ["docs-token"] }))).toBe("variables");
    expect(fieldOf(stdio({ variables: ["A", "A"] }))).toBe("variables");
    expect(fieldOf(stdio({ variables: Array.from({ length: 33 }, (_, i) => `V${i}`) }))).toBe(
      "variables",
    );
  });
  test("refuses remote plain http and credentials", () => {
    expect(fieldOf(http("http://mcp.example.com/mcp"))).toBe("url");
    expect(fieldOf(http("https://u:p@h/mcp"))).toBe("url");
    expect(fieldOf(http("not a url"))).toBe("url");
  });
  test("accepts https and local http", () => {
    for (const u of [
      "https://mcp.example.com/mcp",
      "http://localhost:3000/mcp",
      "http://127.0.0.1/mcp",
      "http://[::1]/mcp",
      "http://[::1]:8080/mcp",
    ]) {
      expect(fieldOf(http(u))).toBe("ok");
    }
  });
  test("refuses bad headers", () => {
    expect(fieldOf(http("https://h/m", { "Bad Header": "x" }))).toBe("headers");
    expect(fieldOf(http("https://h/m", { "X-A": "a\r\nb" }))).toBe("headers.X-A");
    expect(fieldOf(http("https://h/m", { "X-A": "${}" }, ["A"]))).toBe("headers.X-A");
    expect(fieldOf(http("https://h/m", { Authorization: "Bearer ${B}" }, ["A"]))).toBe(
      "headers.Authorization",
    );
  });
  test("accepts declared placeholders", () => {
    expect(fieldOf(http("https://h/m", { "X-Key": "${T}-${T}" }, ["T"]))).toBe("ok");
  });
});
