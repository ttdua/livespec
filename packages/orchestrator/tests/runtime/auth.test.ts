import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createModels } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { isolatedAuthContext } from "../../src/runtime/auth.ts";

describe("isolated auth context", () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env["OPENAI_API_KEY"];
    process.env["OPENAI_API_KEY"] = "sk-from-the-environment";
  });
  afterEach(() => {
    if (saved === undefined) delete process.env["OPENAI_API_KEY"];
    else process.env["OPENAI_API_KEY"] = saved;
  });

  test("Environment keys are ignored", async () => {
    expect(await isolatedAuthContext.env("OPENAI_API_KEY")).toBeUndefined();
    expect(await isolatedAuthContext.fileExists("~/.aws/credentials")).toBe(false);
    expect(await isolatedAuthContext.fileExists("/")).toBe(false);
  });

  test("Provider without a stored credential has no auth", async () => {
    const models = createModels({ authContext: isolatedAuthContext });
    models.setProvider(openaiProvider());
    expect(await models.checkAuth("openai")).toBeUndefined();
    expect(await models.getAuth("openai")).toBeUndefined();
  });

  test("the default context does see the key (control)", async () => {
    const models = createModels();
    models.setProvider(openaiProvider());
    expect(await models.checkAuth("openai")).toBeDefined();
  });
});
