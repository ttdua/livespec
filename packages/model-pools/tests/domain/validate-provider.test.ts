import { describe, expect, test } from "bun:test";
import type { Result } from "@livespec/contracts";
import type { InvalidProvider } from "../../src/domain/issues.ts";
import type { OrchestratorProvider } from "../../src/domain/orchestrator-providers.ts";
import { validateProvider } from "../../src/domain/validate-provider.ts";

const BUILTINS = new Set(["anthropic", "openai"]);

const model = {
  id: "gpt-6-sol",
  name: "GPT 6 Sol",
  contextWindow: 1050000,
  maxTokens: 128000,
  reasoning: true,
};

const CUSTOM = {
  kind: "custom",
  id: "commandcode",
  name: "Command Code",
  wire: "openai-completions",
  baseUrl: "https://api.commandcode.ai/provider/v1",
  headers: {},
  auth: "api-key",
  keyHeader: "authorization",
  models: [model],
};

const run = (input: unknown) => validateProvider(input, BUILTINS);
const paths = (r: Result<OrchestratorProvider, InvalidProvider>): string[] =>
  r.ok ? [] : r.error.details.issues.map((i) => i.path);

describe("validateProvider", () => {
  test("a valid custom provider is returned", () => {
    expect(run(CUSTOM)).toEqual({ ok: true, value: CUSTOM as never });
  });

  test("a valid built-in provider is returned", () => {
    expect(run({ kind: "builtin", id: "anthropic", name: "Anthropic" })).toEqual({
      ok: true,
      value: { kind: "builtin", id: "anthropic", name: "Anthropic" },
    });
  });

  test("an invalid custom provider reports every bad path", () => {
    const r = run({
      ...CUSTOM,
      id: "Command Code",
      baseUrl: "api.example.com",
      headers: { Authorization: "Bearer x" },
      models: [{ ...model, contextWindow: 0 }],
    });
    expect(r.ok).toBe(false);
    expect(paths(r)).toEqual(
      expect.arrayContaining(["id", "baseUrl", "headers.Authorization", "models.0.contextWindow"]),
    );
    if (!r.ok) expect(r.error.code).toBe("invalid-provider");
  });

  test("a custom id shadowing a built-in is refused", () => {
    expect(paths(run({ ...CUSTOM, id: "openai" }))).toEqual(["id"]);
  });

  test("an unknown built-in id is refused", () => {
    expect(paths(run({ kind: "builtin", id: "acme", name: "Acme" }))).toEqual(["id"]);
  });

  test("an empty name is refused", () => {
    expect(paths(run({ ...CUSTOM, name: "" }))).toEqual(["name"]);
  });

  test("a duplicate model id is reported on the second", () => {
    expect(paths(run({ ...CUSTOM, models: [model, model] }))).toEqual(["models.1.id"]);
  });

  test("model fields are checked", () => {
    const r = run({
      ...CUSTOM,
      models: [{ id: "", name: "", contextWindow: 1.5, maxTokens: -1, reasoning: "yes" }],
    });
    expect(paths(r)).toEqual(
      expect.arrayContaining([
        "models.0.id",
        "models.0.name",
        "models.0.contextWindow",
        "models.0.maxTokens",
        "models.0.reasoning",
      ]),
    );
  });

  test("an anthropic base URL without /v1 is refused", () => {
    const r = run({
      ...CUSTOM,
      wire: "anthropic-messages",
      baseUrl: "https://gw.example.com",
    });
    expect(paths(r)).toEqual(["baseUrl"]);
  });

  test("an anthropic base URL ending in /v1 is accepted", () => {
    const r = run({
      ...CUSTOM,
      wire: "anthropic-messages",
      keyHeader: "x-api-key",
      baseUrl: "https://api.anthropic.com/v1",
    });
    expect(r.ok).toBe(true);
  });

  test("a trailing slash is dropped", () => {
    const r = run({ ...CUSTOM, baseUrl: "https://gw.example.com/v1/" });
    expect(r.ok && r.value.kind === "custom" ? r.value.baseUrl : undefined).toBe(
      "https://gw.example.com/v1",
    );
  });

  test("user info, query and fragment are refused", () => {
    for (const baseUrl of [
      "https://u:p@gw.example.com/v1",
      "https://gw.example.com/v1?a=1",
      "https://gw.example.com/v1#x",
      "ftp://gw.example.com/v1",
    ]) {
      expect(paths(run({ ...CUSTOM, baseUrl }))).toEqual(["baseUrl"]);
    }
  });

  test("secret header names are refused in any case", () => {
    expect(paths(run({ ...CUSTOM, headers: { "X-Api-Key": "k" } }))).toEqual(["headers.X-Api-Key"]);
    expect(paths(run({ ...CUSTOM, headers: { authorization: "k" } }))).toEqual([
      "headers.authorization",
    ]);
  });

  test("a header name that is not a token is refused", () => {
    expect(paths(run({ ...CUSTOM, headers: { "bad name": "v" } }))).toEqual(["headers.bad name"]);
  });

  test("an empty header value is refused", () => {
    expect(paths(run({ ...CUSTOM, headers: { "X-Org": "" } }))).toEqual(["headers.X-Org"]);
  });

  test("x-api-key outside the anthropic wire is refused", () => {
    expect(paths(run({ ...CUSTOM, wire: "openai-responses", keyHeader: "x-api-key" }))).toEqual([
      "keyHeader",
    ]);
  });

  test("an unknown wire, auth or kind is refused", () => {
    expect(paths(run({ ...CUSTOM, wire: "grpc" }))).toContain("wire");
    expect(paths(run({ ...CUSTOM, auth: "oauth" }))).toContain("auth");
    expect(paths(run({ ...CUSTOM, kind: "other" }))).toContain("kind");
    expect(paths(run("nope"))).toContain("kind");
  });
});
