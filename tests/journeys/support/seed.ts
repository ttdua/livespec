import type { ForgeErrorCode } from "@livespec/contracts";
// Owner-approved `browser.evaluate` use: seeding and reset only, never UI operations.
// Journeys operate the UI through `agent.act` and assert through `expect`.
import type { Browser } from "@e2e-dev/web";

const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A fixture command takes at most one JSON argument and returns JSON (or nothing). */
type Arg = { [key: string]: Json } | null;

/** Call `app.open('/')` first: the dynamic import resolves against the dev server of the open page. */
async function callFixture(browser: Browser, fn: string, arg: Arg = null): Promise<Json> {
  await browser.locator("html[data-hydrated]").waitFor({ state: "attached" });
  return browser.evaluate(
    async (call: { module: string; fn: string; arg: Arg }) => {
      // the page function is serialised, so it cannot call helpers from this module
      let loaded: unknown;
      try {
        loaded = await import(/* @vite-ignore */ new URL(call.module, location.href).href);
      } catch (cause) {
        throw new Error(`dev fixture module missing at ${call.module}: ${String(cause)}`, {
          cause,
        });
      }
      const target: unknown =
        typeof loaded === "object" && loaded !== null
          ? Object.getOwnPropertyDescriptor(loaded, call.fn)?.value
          : undefined;
      if (typeof target !== "function") throw new Error(`dev fixture function missing: ${call.fn}`);
      const result: unknown = await Reflect.apply(
        target,
        undefined,
        call.arg === null ? [] : [call.arg],
      );
      return result === undefined ? null : JSON.parse(JSON.stringify(result));
    },
    { module: REMOTE, fn, arg },
  );
}

export async function seedProject(browser: Browser): Promise<string> {
  const id = await callFixture(browser, "seedProject");
  if (typeof id !== "string") throw new Error("seedProject returned no project id");
  return id;
}

export async function resetFixture(browser: Browser): Promise<void> {
  await callFixture(browser, "resetFixture");
}

export async function seedAccounts(
  browser: Browser,
  accounts: {
    github: string[];
    gitea: string[];
    ghFails?: ForgeErrorCode;
    dropAfterListings?: number;
  },
): Promise<void> {
  await callFixture(browser, "seedAccounts", accounts);
}

export async function seedConnection(
  browser: Browser,
  connection: { ref: string; scopes: string[]; checkFails?: ForgeErrorCode },
): Promise<void> {
  await callFixture(browser, "seedConnection", connection);
}

export async function seedRepositories(
  browser: Browser,
  input: {
    connection: string;
    repos: { name: string; push?: boolean; issues?: boolean }[];
    afterListing?: { name: string; push?: boolean; issues?: boolean }[];
  },
): Promise<void> {
  await callFixture(browser, "seedRepositories", input);
}

export async function seedClone(
  browser: Browser,
  behaviour: string,
  later?: string,
): Promise<void> {
  await callFixture(
    browser,
    "seedClone",
    later === undefined ? { behaviour } : { behaviour, later },
  );
}

/** Stores projects on github.com without cloning them, each with its connection reference. */
export async function seedProjects(
  browser: Browser,
  repositories: { name: string; connection: string }[],
): Promise<void> {
  await callFixture(browser, "seedProjects", { repositories });
}

export async function releaseClone(browser: Browser): Promise<void> {
  await callFixture(browser, "releaseClone");
}

export async function seedOrchestratorModel(browser: Browser, modelId: string): Promise<void> {
  await callFixture(browser, "seedOrchestratorModel", { modelId });
}

export async function seedEnvironment(browser: Browser, gitVersion: string | null): Promise<void> {
  await callFixture(browser, "seedEnvironment", { gitVersion });
}
