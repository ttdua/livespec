// Owner-approved `browser.evaluate` use: seeding and reset only, never UI operations.
// Journeys operate the UI through `agent.act` and assert through `expect`.
import type { Browser } from "@e2e-dev/web";

const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";

type FixtureFn = "seedProject" | "resetFixture";

/** Call `app.open('/')` first: the dynamic import resolves against the dev server of the open page. */
async function callFixture<T extends string | null>(browser: Browser, fn: FixtureFn): Promise<T> {
  await browser.locator("html[data-hydrated]").waitFor({ state: "attached" });
  const result = await browser.evaluate(
    async (arg: { module: string; fn: string }) => {
      let mod: Record<string, () => Promise<string | null | undefined>>;
      try {
        mod = await import(/* @vite-ignore */ new URL(arg.module, location.href).href);
      } catch (cause) {
        throw new Error(`dev fixture module missing at ${arg.module}: ${String(cause)}`);
      }
      return (await mod[arg.fn]!()) ?? null;
    },
    { module: REMOTE, fn },
  );
  return result as T;
}

export async function seedProject(browser: Browser): Promise<string> {
  const id = await callFixture<string | null>(browser, "seedProject");
  if (id === null) throw new Error("seedProject returned no project id");
  return id;
}

export async function resetFixture(browser: Browser): Promise<void> {
  await callFixture<string | null>(browser, "resetFixture");
}
