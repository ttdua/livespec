import type { Page } from "@playwright/test";
import * as v from "valibot";

const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";
const ITEM = "/src/lib/features/dialogs/remote/item.remote.ts";
const SPECS_REMOTE = "/src/lib/features/specs/remote/specs.remote.ts";
const DRAFT = "/src/lib/features/dialogs/remote/draft.remote.ts";
const DOMAIN = "/src/lib/features/dialogs/domain.ts";
const USAGE = "/src/lib/features/usage/remote/usage.remote.ts";

/** The argument shapes the remote functions take; all survive Playwright's evaluate serialisation. */
type DraftValue = Record<string, string | number>;
type RemoteArg =
  | string
  | { id: string; count: number }
  | { projectId: string; count: number }
  | { key: string; value: DraftValue }
  | { repo: string }
  | { projectId: string; count: number; requirements: number }
  | { projectId: string; change: string; op: SpecDeltaOp; target: string; apply: boolean }
  | { days: number }
  | { window: string; timeZone: string; groupBy: string };

type SpecDeltaOp = "change-requirement" | "add-term";

interface RemoteCall {
  module: string;
  name: string;
  args: RemoteArg[];
}

/** Waits for the root layout to hydrate: `goto` resolves at `load`, before that. */
export async function whenHydrated(page: Page): Promise<void> {
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
}

/**
 * Calls the remote function `name` exported by `module` inside the page, so it goes through the
 * app's own client. The module is untyped at runtime, hence the checks on what the import yields.
 */
async function callRemote(
  page: Page,
  module: string,
  name: string,
  ...args: RemoteArg[]
): Promise<unknown> {
  await whenHydrated(page);
  return page.evaluate(
    async (call: RemoteCall): Promise<unknown> => {
      const loaded: unknown = await import(call.module);
      if (typeof loaded !== "object" || loaded === null) {
        throw new Error(`${call.module} did not load as a module`);
      }
      const fn: unknown = Object.getOwnPropertyDescriptor(loaded, call.name)?.value;
      if (typeof fn !== "function") throw new Error(`${call.module} has no function ${call.name}`);
      const result: unknown = Reflect.apply(fn, undefined, call.args);
      return result;
    },
    { module, name, args },
  );
}

/** The page must have loaded an app URL first so the dynamic imports resolve against the dev server. */
export async function ensureApp(page: Page): Promise<void> {
  if (page.url() === "about:blank") await page.goto("/");
}

export async function resetFixture(page: Page): Promise<void> {
  await ensureApp(page);
  await callRemote(page, REMOTE, "resetFixture");
}

export async function setRelatedRows(page: Page, id: string, count: number): Promise<void> {
  await callRemote(page, REMOTE, "setRelatedRows", { id, count });
}

export async function fixtureLoads(page: Page): Promise<number> {
  return v.parse(v.number(), await callRemote(page, REMOTE, "fixtureLoads"));
}

export async function bumpFixture(page: Page, id: string): Promise<void> {
  await callRemote(page, REMOTE, "bumpFixture", id);
}

export async function removeFixture(page: Page, id: string): Promise<void> {
  await callRemote(page, REMOTE, "removeFixture", id);
}

interface EditCall {
  fixture: string;
  items: string;
  domain: string;
  id: string;
}

/** Bumps the item and reconnects, via `.updates()`, every chunk stream of the page's dialog stack. */
export async function editFixture(page: Page, id: string): Promise<void> {
  await whenHydrated(page);
  await page.evaluate(
    async (call: EditCall): Promise<void> => {
      // Each import is untyped at runtime: look the member up and check what it is before using it.
      const member = (source: unknown, name: string): unknown =>
        typeof source === "object" && source !== null
          ? Object.getOwnPropertyDescriptor(source, name)?.value
          : undefined;
      const fn = (source: unknown, name: string): ((...args: unknown[]) => unknown) => {
        const found = member(source, name);
        if (typeof found !== "function") throw new Error(`missing function ${name}`);
        return (...args) => {
          const result: unknown = Reflect.apply(found, source, args);
          return result;
        };
      };

      const domain: unknown = await import(call.domain);
      const items: unknown = await import(call.items);
      const fixture: unknown = await import(call.fixture);
      const chunks = fn(domain, "chunkRefs")(
        fn(domain, "stackFromUrl")(new URL(location.href)),
        member(domain, "MAX_WATCHED_DIALOGS"),
      );
      if (!Array.isArray(chunks)) throw new Error("chunkRefs did not return an array");
      const pending = fn(fixture, "editFixture")(call.id);
      const watchItems = fn(items, "watchItems");
      await fn(
        pending,
        "updates",
      )(
        ...chunks.map((chunk: unknown) => watchItems(Array.isArray(chunk) ? chunk.slice() : chunk)),
      );
    },
    { fixture: REMOTE, items: ITEM, domain: DOMAIN, id },
  );
}

/** Creates the docs-less project `acme/<repo>` (default `demo`); returns its id. */
export async function seedProject(page: Page, repo?: string): Promise<string> {
  await ensureApp(page);
  const id = await (repo === undefined
    ? callRemote(page, REMOTE, "seedProject")
    : callRemote(page, REMOTE, "seedProject", { repo }));
  return v.parse(v.string(), id);
}

/** Seeds the Specs fixture on project `acme/<repo>` (default `demo`); returns the project id. */
export async function seedSpecs(page: Page, repo?: string): Promise<string> {
  await ensureApp(page);
  const id = await (repo === undefined
    ? callRemote(page, REMOTE, "seedSpecs")
    : callRemote(page, REMOTE, "seedSpecs", { repo }));
  return v.parse(v.string(), id);
}

export async function addCapabilities(
  page: Page,
  projectId: string,
  count: number,
  requirements: number,
): Promise<string[]> {
  const ids = await callRemote(page, REMOTE, "addCapabilities", { projectId, count, requirements });
  return v.parse(v.array(v.string()), ids);
}

export async function writeSpecDelta(
  page: Page,
  projectId: string,
  change: string,
  op: SpecDeltaOp,
  target: string,
  apply: boolean,
): Promise<void> {
  await callRemote(page, REMOTE, "writeSpecDelta", { projectId, change, op, target, apply });
}

/** Calls the `getSpecs` query from the page; resolves to the rejection's status and message, if any. */
export async function getSpecsFailure(
  page: Page,
  projectId: string,
): Promise<{ status: unknown; message: unknown } | null> {
  await whenHydrated(page);
  return page.evaluate(
    async (call: { module: string; id: string }) => {
      const loaded: unknown = await import(call.module);
      const fn: unknown =
        typeof loaded === "object" && loaded !== null
          ? Object.getOwnPropertyDescriptor(loaded, "getSpecs")?.value
          : undefined;
      if (typeof fn !== "function") throw new Error("missing getSpecs");
      try {
        await Reflect.apply(fn, undefined, [call.id]);
        return null;
      } catch (e: unknown) {
        const field = (name: string): unknown =>
          typeof e === "object" && e !== null
            ? Object.getOwnPropertyDescriptor(e, name)?.value
            : undefined;
        const body = field("body");
        const message =
          typeof body === "object" && body !== null
            ? Object.getOwnPropertyDescriptor(body, "message")?.value
            : field("message");
        return { status: field("status"), message };
      }
    },
    { module: SPECS_REMOTE, id: projectId },
  );
}

export async function setAttention(page: Page, projectId: string, count: number): Promise<void> {
  await callRemote(page, REMOTE, "setAttention", { projectId, count });
}

export async function liveSubscribers(page: Page): Promise<number> {
  return v.parse(v.number(), await callRemote(page, REMOTE, "liveSubscribers"));
}

export async function saveDraft(page: Page, key: string, value: DraftValue): Promise<void> {
  await callRemote(page, DRAFT, "saveDraft", { key, value });
}

export async function getDraft(page: Page, key: string): Promise<unknown> {
  return callRemote(page, DRAFT, "getDraft", key);
}

/** Client-side navigation through kit's own anchor handling, so history grows like a user click. */
export async function navigateInApp(page: Page, href: string): Promise<void> {
  await whenHydrated(page);
  await page.evaluate((target: string) => {
    const anchor = document.createElement("a");
    anchor.href = target;
    anchor.textContent = "e2e-nav";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  }, href);
}

const seededUsageSchema = v.object({
  projects: v.array(v.object({ id: v.string(), name: v.string() })),
  changes: v.array(v.object({ id: v.string(), name: v.string(), projectId: v.string() })),
});

export type SeededUsage = v.InferOutput<typeof seededUsageSchema>;

export async function seedUsage(page: Page, days?: 1 | 20): Promise<SeededUsage> {
  await ensureApp(page);
  const json = await callRemote(
    page,
    REMOTE,
    "seedUsage",
    ...(days === undefined ? [] : [{ days }]),
  );
  return v.parse(seededUsageSchema, JSON.parse(v.parse(v.string(), json)));
}

export async function usageCalls(page: Page): Promise<number> {
  return v.parse(v.number(), await callRemote(page, REMOTE, "usageCalls"));
}

/** The HTTP status of the error `getUsageCosts` rejects with, or 0 when it resolves. */
export async function getUsageCostsStatus(
  page: Page,
  arg: { window: string; timeZone: string; groupBy: string },
): Promise<number> {
  await ensureApp(page);
  await whenHydrated(page);
  return page.evaluate(
    async (call: { module: string; arg: typeof arg }): Promise<number> => {
      const loaded: unknown = await import(call.module);
      const fn: unknown =
        typeof loaded === "object" && loaded !== null
          ? Object.getOwnPropertyDescriptor(loaded, "getUsageCosts")?.value
          : undefined;
      if (typeof fn !== "function") throw new Error("getUsageCosts is not exported");
      try {
        await Reflect.apply(fn, undefined, [call.arg]);
        return 0;
      } catch (cause) {
        const status: unknown =
          typeof cause === "object" && cause !== null
            ? Object.getOwnPropertyDescriptor(cause, "status")?.value
            : undefined;
        return typeof status === "number" ? status : -1;
      }
    },
    { module: USAGE, arg },
  );
}
