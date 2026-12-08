import { afterEach, describe, expect, test } from "bun:test";
import { createRegistry } from "@livespec/di";
import { installApp } from "../../../apps/web/src/lib/server/composition/app-holder.ts";
import {
  appScope,
  resetAppScopeForTest,
  setDevComposer,
} from "../../../apps/web/src/lib/server/composition/app-scope.ts";

afterEach(() => resetAppScopeForTest());

describe("appScope", () => {
  test("returns the installed app", async () => {
    const app = createRegistry().build();
    installApp(app);
    expect(await appScope()).toBe(app);
  });

  test("rejects without an app or a dev composer", async () => {
    await expect(appScope()).rejects.toThrow("App container is not installed");
  });

  test("calls the dev composer once across calls", async () => {
    const app = createRegistry().build();
    let calls = 0;
    setDevComposer(async () => {
      calls++;
      return app;
    });
    expect(await appScope()).toBe(app);
    expect(await appScope()).toBe(app);
    expect(calls).toBe(1);
  });
});
