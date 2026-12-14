// Owner-approved `browser.evaluate` use: seeding and reset only, never UI operations.
// Journeys operate the UI through `agent.act` and assert through `expect`.
import type { Browser } from "@e2e-dev/web";
import * as v from "valibot";

const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";

type FixtureFn = "seedProject" | "seedSpecs" | "seedUsage" | "resetFixture";

/** Call `app.open('/')` first: the dynamic import resolves against the dev server of the open page. */
async function callFixture(
  browser: Browser,
  fn: FixtureFn,
  args: { repo: string }[] = [],
): Promise<string | null> {
  await browser.locator("html[data-hydrated]").waitFor({ state: "attached" });
  return browser.evaluate(
    async (arg: { module: string; fn: string; args: { repo: string }[] }) => {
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
      const result: unknown = await Reflect.apply(call, undefined, arg.args);
      if (result === undefined || result === null) return null;
      if (typeof result !== "string")
        throw new Error(`dev fixture ${arg.fn} returned a non-string`);
      return result;
    },
    { module: REMOTE, fn, args },
  );
}

export async function seedProject(browser: Browser): Promise<string> {
  const id = await callFixture(browser, "seedProject");
  if (id === null) throw new Error("seedProject returned no project id");
  return id;
}

export async function seedSpecs(browser: Browser): Promise<string> {
  // own repo: seeded docs must not leak into the empty `acme/demo` project of other journeys
  const id = await callFixture(browser, "seedSpecs", [{ repo: "specs-demo" }]);
  if (id === null) throw new Error("seedSpecs returned no project id");
  return id;
}

export async function resetFixture(browser: Browser): Promise<void> {
  await callFixture(browser, "resetFixture");
}

const seededUsageSchema = v.object({
  projects: v.array(v.object({ id: v.string(), name: v.string() })),
  changes: v.array(v.object({ id: v.string(), name: v.string(), projectId: v.string() })),
});

export type SeededUsage = v.InferOutput<typeof seededUsageSchema>;

/** Seeds the fixed usage scenario (design D11) through the dev fixture. */
export async function seedUsage(browser: Browser): Promise<SeededUsage> {
  const json = await callFixture(browser, "seedUsage");
  if (json === null) throw new Error("seedUsage returned nothing");
  return v.parse(seededUsageSchema, JSON.parse(json));
}
