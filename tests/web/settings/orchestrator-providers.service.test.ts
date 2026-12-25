import { expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import {
  addPoolModel,
  discoverModels,
  orchestratorProvidersView,
  removePoolModel,
  removeProvider,
  saveProvider,
  setProviderKey,
} from "../../../apps/web/src/lib/features/settings/server/orchestrator-providers.service.ts";
import type { ProviderForm } from "../../../apps/web/src/lib/features/settings/schemas/orchestrator-provider.schema.ts";

const form: ProviderForm = {
  kind: "custom",
  id: "commandcode",
  name: "Command Code",
  wire: "openai-completions",
  baseUrl: "https://x/v1",
  auth: "api-key",
  keyHeader: "authorization",
  headers: [{ name: "X-Org", value: "acme" }],
  models: [],
};

/** What a save reads besides its command: no stored provider, no built-in one. */
const reads = {
  findProvider: async () => undefined,
  clearProviderKey: async () => ok(undefined),
  builtinProviderChoices: () => [],
};

const stamps = { stamp: (scope: string) => `${scope}.0` };

const customView = {
  ...form,
  kind: "custom",
  headers: { "X-Org": "acme" },
  keyState: "not-set",
  poolModels: [],
};

test("view makes one listProviders call and carries built-in choices", async () => {
  let calls = 0;
  const view = await orchestratorProvidersView(
    {
      listProviders: async () => {
        calls++;
        return [customView] as never;
      },
      builtinProviderChoices: () => [{ id: "openai", name: "OpenAI" }],
    },
    stamps,
  );
  expect(calls).toBe(1);
  expect(view.builtin).toEqual([{ id: "openai", name: "OpenAI" }]);
});

test("the view carries the orchestrator stamp read before listProviders", async () => {
  let count = 0;
  const view = await orchestratorProvidersView(
    {
      listProviders: async () => {
        count++;
        return [];
      },
      builtinProviderChoices: () => [],
    },
    { stamp: (scope) => `${scope}.${count}` },
  );
  expect(view.version).toBe("orchestrator.0");
});

test("Saving a provider registers it with headers as a record, then the view lists it", async () => {
  const stored: unknown[] = [];
  const pools = {
    ...reads,
    registerProvider: async (input: unknown) => {
      stored.push(input);
      return ok(input as never);
    },
    editProvider: async () => err(domainError("provider-not-found", "x")),
  };
  const saved = await saveProvider(pools, form);
  expect(saved.ok).toBe(true);
  expect(stored[0]).toMatchObject({ id: "commandcode", headers: { "X-Org": "acme" } });
  const view = await orchestratorProvidersView(
    { listProviders: async () => [customView] as never, builtinProviderChoices: () => [] },
    stamps,
  );
  expect(view.providers[0]).toMatchObject({ id: "commandcode", keyState: "not-set" });
});

test("originalId edits; a rename is refused at id", async () => {
  let edited = 0;
  const pools = {
    ...reads,
    registerProvider: async () => err(domainError("provider-exists", "x")),
    editProvider: async (i: unknown) => {
      edited++;
      return ok(i as never);
    },
  };
  expect((await saveProvider(pools, { ...form, originalId: "commandcode" })).ok).toBe(true);
  expect(edited).toBe(1);
  const renamed = await saveProvider(pools, { ...form, originalId: "other" });
  expect(!renamed.ok && renamed.error[0]?.path).toEqual(["id"]);
});

test("validation issues land at their paths; provider-exists at id", async () => {
  const invalid = await saveProvider(
    {
      ...reads,
      registerProvider: async () =>
        err(
          domainError("invalid-provider", "bad", {
            issues: [{ path: "models.1.name", message: "must not be empty" }],
          }),
        ),
      editProvider: async () => err(domainError("provider-not-found", "x")),
    },
    form,
  );
  expect(!invalid.ok && invalid.error).toEqual([
    { path: ["models", "1", "name"], message: "must not be empty" },
  ]);
  const exists = await saveProvider(
    {
      ...reads,
      registerProvider: async () => err(domainError("provider-exists", "x")),
      editProvider: async () => err(domainError("provider-not-found", "x")),
    },
    form,
  );
  expect(!exists.ok && exists.error[0]?.path).toEqual(["id"]);
});

test("Key form never echoes the key", async () => {
  const result = await setProviderKey(
    { setProviderKey: async () => err(domainError("provider-not-found", "provider ghost")) },
    "ghost",
    "sk-SECRET-1",
  );
  expect(!result.ok && result.error).toEqual([
    { path: ["providerId"], message: "This provider no longer exists.", gone: true },
  ]);
  expect(JSON.stringify(result)).not.toContain("sk-SECRET-1");
  const ok1 = await setProviderKey(
    { setProviderKey: async () => ok(undefined) },
    "p",
    "sk-SECRET-1",
  );
  expect(JSON.stringify(ok1)).not.toContain("sk-SECRET-1");
});

test("Removing a used model through its form names the project at modelId", async () => {
  const result = await removePoolModel(
    {
      removeOrchestratorModel: async () =>
        err(domainError("model-in-use", "used", { projects: [{ id: "p1", name: "p1" }] })),
    },
    "fixture/m-1",
  );
  expect(!result.ok && result.error[0]?.path).toEqual(["modelId"]);
  expect(!result.ok && result.error[0]?.message).toContain("p1");
});

test.each(["unknown-provider", "unknown-model", "model-exists"] as const)(
  "%s maps to modelId",
  async (code) => {
    const result = await addPoolModel(
      { addOrchestratorModel: async () => err(domainError(code, "x")) },
      "a/b",
    );
    expect(!result.ok && result.error[0]?.path).toEqual(["modelId"]);
  },
);

test("provider-in-use names the models at id", async () => {
  const result = await removeProvider(
    {
      removeProvider: async () =>
        err(domainError("provider-in-use", "x", { models: ["p/m-1", "p/m-2"] })),
    },
    "p",
  );
  expect(!result.ok && result.error[0]).toMatchObject({ path: ["id"] });
  expect(!result.ok && result.error[0]?.message).toContain("p/m-2");
});

test("Discovery returns candidates and never mutates; refusals are form-level", async () => {
  let calls = 0;
  const found = await discoverModels(
    {
      discoverProviderModels: async () => {
        calls++;
        return ok([{ id: "m-1", name: "M 1" }]);
      },
    },
    "p",
  );
  expect(found.ok && found.value[0]?.id).toBe("m-1");
  expect(calls).toBe(1);
  for (const code of ["no-credential", "discovery-failed"] as const) {
    const refused = await discoverModels(
      { discoverProviderModels: async () => err(domainError(code, "x")) },
      "p",
    );
    expect(!refused.ok && refused.error[0]?.path).toEqual([]);
  }
});

const refusing = (issues: { path: string; message: string }[]) => ({
  ...reads,
  registerProvider: async () => err(domainError("invalid-provider", "bad", { issues })),
  editProvider: async () => err(domainError("provider-not-found", "x")),
});

const model = { id: "m-1", name: "M 1", contextWindow: 10, maxTokens: 5, reasoning: false };

test("a removed model row is not stored and issues keep the index the form sent", async () => {
  const stored: unknown[] = [];
  const rows = {
    ...form,
    models: [undefined, model, undefined, { ...model, id: "m-2" }],
  };
  await saveProvider(
    {
      ...reads,
      registerProvider: async (input: unknown) => {
        stored.push(input);
        return ok(input as never);
      },
      editProvider: async () => err(domainError("provider-not-found", "x")),
    },
    rows,
  );
  expect(stored[0]).toMatchObject({ models: [{ id: "m-1" }, { id: "m-2" }] });
  const refused = await saveProvider(
    refusing([{ path: "models.1.name", message: "must be a non-empty string" }]),
    rows,
  );
  expect(!refused.ok && refused.error).toEqual([
    { path: ["models", "3", "name"], message: "must be a non-empty string" },
  ]);
});

test("a header issue lands on the row that holds the header", async () => {
  const headers = [undefined, { name: "X-Org", value: "a" }, { name: "x.api key", value: "b" }];
  const refused = await saveProvider(
    refusing([{ path: "headers.x.api key", message: "must be an HTTP token" }]),
    { ...form, headers },
  );
  expect(!refused.ok && refused.error).toEqual([
    { path: ["headers", "2", "name"], message: "must be an HTTP token" },
  ]);
});

test("a header given twice is refused on its second row, in any case", async () => {
  const headers = [
    { name: "X-Org", value: "a" },
    { name: "x-org", value: "b" },
  ];
  const refused = await saveProvider(refusing([]), { ...form, headers });
  expect(!refused.ok && refused.error).toEqual([
    { path: ["headers", "1", "name"], message: "is declared twice" },
  ]);
});
