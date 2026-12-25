import { expect, test } from "bun:test";
import * as v from "valibot";
import * as orchestratorProviderSchema from "../../../apps/web/src/lib/features/settings/schemas/orchestrator-provider.schema.ts";
import { appSettingsFormSchema } from "../../../apps/web/src/lib/features/settings/schemas/app-settings.schema.ts";
import { appConfigFormSchema } from "../../../apps/web/src/lib/features/settings/schemas/app-config.schema.ts";
import {
  deleteProjectFormSchema,
  denialFormSchema,
  optInFormSchema,
  skillSettingFormSchema,
  writableFoldersFormSchema,
} from "../../../apps/web/src/lib/features/settings/schemas/project-settings.schema.ts";
import { serverFormSchema } from "../../../apps/web/src/lib/features/settings/schemas/server.schema.ts";
import { sourceFormSchema } from "../../../apps/web/src/lib/features/settings/schemas/source.schema.ts";

function parsed<T extends v.GenericSchema>(schema: T, input: unknown): v.InferOutput<T> {
  const result = v.safeParse(schema, input);
  if (!result.success) throw new Error(JSON.stringify(result.issues.map((i) => i.message)));
  return result.output;
}
const passes = (schema: v.GenericSchema, input: unknown) => v.safeParse(schema, input).success;

test("empty roles and phase kinds become null, never []", () => {
  const base = { projectId: "p1", name: "fixture-a", enabled: true };
  expect(parsed(skillSettingFormSchema, { ...base, roles: [], phaseKinds: [] })).toMatchObject({
    roles: null,
    phaseKinds: null,
  });
  expect(parsed(skillSettingFormSchema, base)).toMatchObject({ roles: null, phaseKinds: null });
  expect(
    parsed(skillSettingFormSchema, { ...base, roles: ["main"], phaseKinds: ["build"] }),
  ).toMatchObject({ roles: ["main"], phaseKinds: ["build"] });
  expect(parsed(optInFormSchema, { projectId: "p1", name: "docs", on: true })).toMatchObject({
    roles: null,
    phaseKinds: null,
  });
});

test("the writable folders field takes up to 60 000 characters", () => {
  const base = { projectId: "p1", expectedVersion: 1 };
  expect(passes(writableFoldersFormSchema, { ...base, folders: "a".repeat(60_000) })).toBe(true);
  expect(passes(writableFoldersFormSchema, { ...base, folders: "a".repeat(60_001) })).toBe(false);
});

test("tracesSampleRate '1,5' is refused by type", () => {
  expect(passes(appConfigFormSchema, { tracesSampleRate: "1,5" })).toBe(false);
  expect(passes(appConfigFormSchema, { tracesSampleRate: 2 })).toBe(true);
  expect(passes(appConfigFormSchema, { logs: "maybe" })).toBe(false);
  expect(parsed(appConfigFormSchema, { _dsn: "", environment: "" })).toEqual({
    _dsn: "",
    environment: "",
  });
});

test("serverFormSchema turns lines into args, headers and variables", () => {
  const out = parsed(serverFormSchema, {
    name: "docs",
    transport: "http",
    url: "https://x.example/mcp",
    args: "-a\n\n  -b  \r\n",
    headers: "Authorization: Bearer ${TOKEN}\nX-Mode:  fast ",
    variables: "TOKEN\nOTHER\n",
  });
  expect(out.args).toEqual(["-a", "-b"]);
  expect(out.headers).toEqual({ Authorization: "Bearer ${TOKEN}", "X-Mode": "fast" });
  expect(out.variables).toEqual(["TOKEN", "OTHER"]);
  const empty = parsed(serverFormSchema, { name: "d", transport: "stdio", command: "/bin/x" });
  expect(empty).toMatchObject({ args: [], headers: {}, variables: [] });
  expect(passes(serverFormSchema, { name: "d", transport: "http", headers: "no colon" })).toBe(
    false,
  );
});

test("denialFormSchema maps role all to null", () => {
  const base = { projectId: "p", agentId: "pi", kind: "tool", name: "web_search", action: "deny" };
  expect(parsed(denialFormSchema, { ...base, role: "all" }).role).toBeNull();
  expect(parsed(denialFormSchema, { ...base, role: "reviewer" }).role).toBe("reviewer");
});

test("source schema", () => {
  expect(passes(sourceFormSchema, { kind: "folder", path: "/a" })).toBe(true);
  expect(passes(sourceFormSchema, { kind: "git", url: "https://a", ref: "main" })).toBe(true);
  expect(passes(sourceFormSchema, { kind: "folder", url: "x" })).toBe(false);
});

test("deleteProjectFormSchema needs a project id", () => {
  expect(passes(deleteProjectFormSchema, { projectId: "p1" })).toBe(true);
  expect(passes(deleteProjectFormSchema, {})).toBe(false);
  expect(passes(deleteProjectFormSchema, { projectId: "" })).toBe(false);
});

test("orchestrator provider schemas", () => {
  const s = orchestratorProviderSchema;
  const parsedForm = parsed(s.providerFormSchema, {
    kind: "custom",
    id: "cc",
    name: "CC",
    headers: [{ name: "X-Org", value: "acme" }],
  });
  expect(parsedForm.headers).toEqual([{ name: "X-Org", value: "acme" }]);
  expect(passes(s.providerFormSchema, { kind: "other", id: "a", name: "b" })).toBe(false);
  expect(passes(s.providerKeyFormSchema, { providerId: "p", _key: "" })).toBe(false);
  expect(passes(s.providerKeyFormSchema, { providerId: "p", _key: "sk-1" })).toBe(true);
  expect(passes(s.poolModelAddFormSchema, { modelId: "" })).toBe(false);
  expect(passes(s.poolModelRemoveFormSchema, { modelId: "p/m" })).toBe(true);
  expect(passes(s.discoverArgumentSchema, "")).toBe(false);
});

test("a provider form keeps the index of its rows and words its numbers", () => {
  const row = { id: "m-1", name: "M 1", contextWindow: 10, maxTokens: 5 };
  const base = { kind: "custom", id: "cc", name: "CC" };
  const gaps: unknown[] = [];
  gaps[1] = row;
  const { models } = parsed(orchestratorProviderSchema.providerFormSchema, {
    ...base,
    models: gaps,
  });
  expect(models).toEqual([undefined, { ...row, reasoning: false }]);
  const refused = v.safeParse(orchestratorProviderSchema.providerFormSchema, {
    ...base,
    models: [row, { ...row, maxTokens: undefined }],
  });
  expect(refused.issues?.map((issue) => issue.message)).toEqual([
    "Use a whole number of at least 1.",
  ]);
  expect(refused.issues?.[0]?.path?.map((item) => item.key)).toEqual(["models", 1, "maxTokens"]);
});

test("outboxRetentionDays arrives as a string and becomes a number", () => {
  const base = { expectedVersion: 1, projectsRoot: "/p", totalSessions: 8, shapingSessions: 2 };
  expect(parsed(appSettingsFormSchema, { ...base, outboxRetentionDays: "7" })).toMatchObject({
    outboxRetentionDays: 7,
  });
  expect(passes(appSettingsFormSchema, { ...base, outboxRetentionDays: "14" })).toBe(false);
});
