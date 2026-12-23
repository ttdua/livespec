import type { ForgeErrorCode } from "@livespec/contracts";
// Owner-approved `browser.evaluate` use: seeding and reset only, never UI operations.
// Journeys operate the UI through `agent.act` and assert through `expect`.
import type { Browser } from "@e2e-dev/web";
import * as v from "valibot";

/** The repository `seedSpecs` uses; `seedChat({ repo })` with it puts a chat on the same project. */
export const SPECS_REPO = "specs-demo";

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

/** `requirements` adds named requirements to `rate-limit`; `seedChat({ repo: SPECS_REPO })` shares the project. */
export async function seedSpecs(
  browser: Browser,
  requirements: readonly string[] = [],
): Promise<string> {
  // own repo: seeded docs must not leak into the empty `acme/demo` project of other journeys
  const id = await callFixture(browser, "seedSpecs", {
    repo: SPECS_REPO,
    requirements: [...requirements],
  });
  if (typeof id !== "string") throw new Error("seedSpecs returned no project id");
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

const seededUsageSchema = v.object({
  projects: v.array(v.object({ id: v.string(), name: v.string() })),
  changes: v.array(v.object({ id: v.string(), name: v.string(), projectId: v.string() })),
});

export type SeededUsage = v.InferOutput<typeof seededUsageSchema>;

/** Seeds the fixed usage scenario (design D11) through the dev fixture. */
export async function seedUsage(browser: Browser): Promise<SeededUsage> {
  const json = v.parse(v.string(), await callFixture(browser, "seedUsage"));
  return v.parse(seededUsageSchema, JSON.parse(json));
}

const seededSettingsSchema = v.object({
  projectId: v.string(),
  heldProjectId: v.string(),
  skillFolders: v.object({ pair: v.string(), empty: v.string(), outside: v.string() }),
  servers: v.array(v.string()),
});

export type SeededSettings = v.InferOutput<typeof seededSettingsSchema>;
export type SettingsVariant =
  | "skills-imported"
  | "skill-changed"
  | "spec-init-available"
  | "dsn-stored";

/** Seeds the settings scenario (design D10) through the dev fixture; `variant` adds one precondition. */
export async function seedSettings(
  browser: Browser,
  variant?: SettingsVariant,
): Promise<SeededSettings> {
  const json = v.parse(
    v.string(),
    await callFixture(browser, "seedSettings", variant === undefined ? null : { variant }),
  );
  return v.parse(seededSettingsSchema, JSON.parse(json));
}

/** Stores a failed `fixture.effect` through the dev fixture; retrying it succeeds. */
export async function seedFailedEffect(
  browser: Browser,
  effect: { key: string; lastError: string },
): Promise<void> {
  await callFixture(browser, "seedFailedEffect", effect);
}

const seededBoardSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type BoardScenario =
  | "flow-order"
  | "phases-only"
  | "closed"
  | "ordering"
  | "reasons"
  | "actions"
  | "shapings"
  | "count"
  | "missing-pack"
  | "two-reviews"
  | "linked-issue";

export type SeededBoard = v.InferOutput<typeof seededBoardSchema>;

/** Seeds one board scenario (`acme/board-<scenario>`); `ids` maps row names to ids. */
export async function seedBoard(
  browser: Browser,
  scenario: BoardScenario,
  count?: number,
): Promise<SeededBoard> {
  const arg = count === undefined ? { scenario } : { scenario, count };
  return v.parse(seededBoardSchema, await callFixture(browser, "seedBoard", arg));
}

/** Stores a waiting request through the fixture and announces it as opened. */
export async function seedWaitingRequest(
  browser: Browser,
  row: { projectId: string; requestId: string; ask: string; whyNow: string; round?: number },
): Promise<void> {
  await callFixture(browser, "seedWaitingRequest", row);
}

const seededChatSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededChat = v.InferOutput<typeof seededChatSchema>;

/** What `seedChat` stores; see the dev fixture for the placeholders `text` may hold. */
export type ChatSeed = {
  repo?: string;
  forge?: "unavailable" | "read-fails";
  changes?: {
    name: string;
    start?: boolean;
    phase?: string;
    advanceTo?: string;
    abandon?: boolean;
    merge?: boolean;
  }[];
  requests?: { change: string; ask: string; whyNow: string }[];
  shapings?: { title: string }[];
  forgeItems?: {
    number: number;
    kind: "issue" | "pull-request";
    title: string;
    state: "open" | "closed" | "merged";
  }[];
  messages: {
    author: "user" | "orchestrator";
    text: string;
    widgets?: string[];
    thread?: string;
    routing?: { decision: "reply" | "command" | "attach" | "shape"; change?: string };
    redirects?: { decision: "reply" | "command" | "attach" | "shape"; change?: string }[];
  }[];
};

/** Seeds one chat (design D14): messages with routing, changes, requests, Shapings and forge items. */
export async function seedChat(browser: Browser, chat: ChatSeed): Promise<SeededChat> {
  return v.parse(seededChatSchema, await callFixture(browser, "seedChat", { ...chat }));
}
