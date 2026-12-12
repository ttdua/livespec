// Owner-approved `browser.evaluate` use: seeding and reset only, never UI operations.
// Journeys operate the UI through `agent.act` and assert through `expect`.
import type { Browser } from "@e2e-dev/web";

const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";

type FixtureFn = "seedProject" | "resetFixture";

/** Call `app.open('/')` first: the dynamic import resolves against the dev server of the open page. */
async function callFixture(browser: Browser, fn: FixtureFn): Promise<string | null> {
  await browser.locator("html[data-hydrated]").waitFor({ state: "attached" });
  return browser.evaluate(
    async (arg: { module: string; fn: string }) => {
      // the page function is serialised, so it cannot call helpers from this module
      let loaded: unknown;
      try {
        loaded = await import(/* @vite-ignore */ new URL(arg.module, location.href).href);
      } catch (cause) {
        throw new Error(`dev fixture module missing at ${arg.module}: ${String(cause)}`, { cause });
      }
      const call: unknown =
        typeof loaded === "object" && loaded !== null
          ? Object.getOwnPropertyDescriptor(loaded, arg.fn)?.value
          : undefined;
      if (typeof call !== "function") throw new Error(`dev fixture function missing: ${arg.fn}`);
      const result: unknown = await Reflect.apply(call, undefined, []);
      if (result === undefined || result === null) return null;
      if (typeof result !== "string")
        throw new Error(`dev fixture ${arg.fn} returned a non-string`);
      return result;
    },
    { module: REMOTE, fn },
  );
}

export async function seedProject(browser: Browser): Promise<string> {
  const id = await callFixture(browser, "seedProject");
  if (id === null) throw new Error("seedProject returned no project id");
  return id;
}

export async function resetFixture(browser: Browser): Promise<void> {
  await callFixture(browser, "resetFixture");
}
