import type { ForgeErrorCode } from "@livespec/contracts";
import type { Page } from "@playwright/test";
import * as v from "valibot";

const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";
const ITEM = "/src/lib/features/dialogs/remote/item.remote.ts";
const SPECS_REMOTE = "/src/lib/features/specs/remote/specs.remote.ts";
const DRAFT = "/src/lib/features/dialogs/remote/draft.remote.ts";
const HOOK = "/src/lib/features/dialogs/hooks/use-stack-versions.svelte.ts";
const USAGE = "/src/lib/features/usage/remote/usage.remote.ts";

export type SettingsVariant =
  | "skills-imported"
  | "skill-changed"
  | "spec-init-available"
  | "dsn-stored";

/** The argument shapes the remote functions take; all survive Playwright's evaluate serialisation. */
type DraftValue = Record<string, string | number>;
type RemoteArg =
  | string
  | { id: string; count: number }
  | { projectId: string; count: number }
  | { key: string; value: DraftValue }
  | { repo: string }
  | { projectId: string }
  | { projectId: string; count: number; requirements: number }
  | { projectId: string; change: string; op: SpecDeltaOp; target: string; apply: boolean }
  | { days: number }
  | { rows?: 1 | 20; variant?: SettingsVariant }
  | { key: string; lastError: string }
  | { window: string; timeZone: string; groupBy: string }
  | { scenario: string; count?: number }
  | { projectId: string; changeId?: string; shapingId?: string; reasons: SignalReason[] }
  | { projectId: string; name: string }
  | SeedArg;

/** Arguments of the connections and projects seed commands. */
type SeedArg =
  | { github: string[]; gitea: string[]; ghFails?: ForgeErrorCode }
  | { ref: string; scopes: string[]; checkFails?: ForgeErrorCode }
  | { connection: string; repos: { name: string; push?: boolean; issues?: boolean }[] }
  | { behaviour: string }
  | { modelId: string }
  | { count: number }
  | { gitVersion: string | null }
  | { projectId: string; requestId: string; ask: string; whyNow: string; round?: number }
  | ChatSeedArg
  | { projectId: string; author: "user" | "orchestrator"; text: string; thread?: string }
  | { projectId: string; messageId: string; decision: "reply" | "command" | "shape" }
  | { projectId: string; requestId: string }
  | { projectId: string; change: string }
  | { projectId: string; shapingId: string; changeId: string }
  | { projectId: string; changeId: string }
  | { sessionId: string; updates: SessionStep[] }
  | { changeId: string; to: "next-phase" | "merge" }
  | { shapingId: string; progress: string };

/** What `driveSession` does in order; `path` of a diff may be absolute or relative. */
export type SessionStep =
  | { kind: "start-turn" }
  | { kind: "finish-turn" }
  | { kind: "acknowledge"; line: string }
  | { kind: "message"; text: string }
  | {
      kind: "tool-call";
      name: string;
      status: "started" | "completed" | "failed";
      diffs?: { path: string; oldText?: string; newText: string }[];
      output?: string;
    };

/** What `seedChat` stores; mirrors the journeys' `ChatSeed`. */
export type ChatSeedArg = {
  repo?: string;
  forge?: "unavailable" | "read-fails";
  changes?: {
    name: string;
    start?: boolean;
    phase?: string;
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

export type FixtureCounters = {
  ghCalls: number;
  scopeChecks: number;
  tokenReads: number;
  projectLists: number;
  forgeLists: number;
};

type SignalReason = { code: string; detail?: string };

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
  | "two-reviews";

type SpecDeltaOp = "change-requirement" | "add-term";

interface RemoteCall {
  module: string;
  name: string;
  args: RemoteArg[];
}

/**
 * Readiness convention: wait on a marker the app sets (`data-hydrated`, `data-shortcuts-scope`),
 * never retry an action until it lands.
 * Waits for the root layout to hydrate: `goto` resolves at `load`, before that.
 */
export async function whenHydrated(page: Page): Promise<void> {
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
}

/** Waits until the top dialog scope is active and has a binding, so a shortcut press lands once. */
export async function whenShortcutScope(page: Page, scope: string): Promise<void> {
  await page.locator(`html[data-shortcuts-scope="${scope}"]`).waitFor({ state: "attached" });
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
  hook: string;
  id: string;
}

/** Bumps the item and reconnects, via `.updates()`, every stream the page's dialog stack watches. */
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

      const items: unknown = await import(call.items);
      const fixture: unknown = await import(call.fixture);
      const hook: unknown = await import(call.hook);
      const streams = fn(hook, "currentWatchArgs")();
      if (!Array.isArray(streams)) throw new Error("currentWatchArgs did not return an array");
      const pending = fn(fixture, "editFixture")(call.id);
      const watchItems = fn(items, "watchItems");
      await fn(pending, "updates")(...streams.map((args: unknown) => watchItems(args)));
    },
    { fixture: REMOTE, items: ITEM, hook: HOOK, id },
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

async function seed(page: Page, name: string, ...args: RemoteArg[]): Promise<unknown> {
  await ensureApp(page);
  return callRemote(page, REMOTE, name, ...args);
}

export async function seedAccounts(
  page: Page,
  accounts: { github: string[]; gitea: string[]; ghFails?: ForgeErrorCode },
): Promise<void> {
  await seed(page, "seedAccounts", accounts);
}

export async function seedConnection(
  page: Page,
  connection: { ref: string; scopes: string[]; checkFails?: ForgeErrorCode },
): Promise<void> {
  await seed(page, "seedConnection", connection);
}

export async function seedRepositories(
  page: Page,
  input: { connection: string; repos: { name: string; push?: boolean; issues?: boolean }[] },
): Promise<void> {
  await seed(page, "seedRepositories", input);
}

export async function seedClone(page: Page, behaviour: string): Promise<void> {
  await seed(page, "seedClone", { behaviour });
}

export async function releaseClone(page: Page): Promise<void> {
  await seed(page, "releaseClone");
}

export async function seedOrchestratorModel(page: Page, modelId: string): Promise<void> {
  await seed(page, "seedOrchestratorModel", { modelId });
}

export async function seedEnvironment(page: Page, gitVersion: string | null): Promise<void> {
  await seed(page, "seedEnvironment", { gitVersion });
}

export async function fixtureCounters(page: Page): Promise<FixtureCounters> {
  return v.parse(
    v.object({
      ghCalls: v.number(),
      scopeChecks: v.number(),
      tokenReads: v.number(),
      projectLists: v.number(),
      forgeLists: v.number(),
    }),
    await seed(page, "fixtureCounters"),
  );
}

export async function seedProjects(page: Page, count: number): Promise<void> {
  await seed(page, "seedProjects", { count });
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

const seededSettingsSchema = v.object({
  projectId: v.string(),
  heldProjectId: v.string(),
  skillFolders: v.object({ pair: v.string(), empty: v.string(), outside: v.string() }),
  servers: v.array(v.string()),
});

export type SeededSettings = v.InferOutput<typeof seededSettingsSchema>;

export async function seedSettings(
  page: Page,
  options: { rows?: 1 | 20; variant?: SettingsVariant } = {},
): Promise<SeededSettings> {
  await ensureApp(page);
  const json = await callRemote(page, REMOTE, "seedSettings", options);
  return v.parse(seededSettingsSchema, JSON.parse(v.parse(v.string(), json)));
}

/** Stores a failed `fixture.effect` (the dev fixture handler succeeds on retry). */
export async function seedFailedEffect(
  page: Page,
  effect: { key: string; lastError: string },
): Promise<void> {
  await ensureApp(page);
  await callRemote(page, REMOTE, "seedFailedEffect", effect);
}

/** Total read calls the settings services served since the last reset. */
export async function settingsCalls(page: Page): Promise<number> {
  return v.parse(v.number(), await callRemote(page, REMOTE, "settingsCalls"));
}

const seededBoardSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededBoard = v.InferOutput<typeof seededBoardSchema>;

export async function seedBoard(
  page: Page,
  scenario: BoardScenario,
  count?: number,
): Promise<SeededBoard> {
  const arg = count === undefined ? { scenario } : { scenario, count };
  return v.parse(seededBoardSchema, await callRemote(page, REMOTE, "seedBoard", arg));
}

export async function setBoardSignal(
  page: Page,
  target: { projectId: string; changeId?: string; shapingId?: string; reasons: SignalReason[] },
): Promise<void> {
  await callRemote(page, REMOTE, "setBoardSignal", target);
}

/** Creates a not-started change with a unique key; returns its id. */
export async function addBoardChange(page: Page, projectId: string, name: string): Promise<string> {
  return v.parse(v.string(), await callRemote(page, REMOTE, "addBoardChange", { projectId, name }));
}

export async function boardCalls(page: Page): Promise<{ reads: number; versions: number }> {
  return v.parse(
    v.object({ reads: v.number(), versions: v.number() }),
    await callRemote(page, REMOTE, "boardCalls"),
  );
}

const BOARD_REMOTE = "/src/lib/features/board/remote/board.remote.ts";

const boardRowSchema = v.object({ name: v.string(), updatedAt: v.string() });
const boardViewSchema = v.object({
  changes: v.array(v.object({ rows: v.array(boardRowSchema) })),
});

/** The ISO `updatedAt` of the change row `name`, read through `getBoard` in the page. */
export async function boardRowUpdatedAt(
  page: Page,
  projectId: string,
  name: string,
): Promise<string> {
  const board = v.parse(
    boardViewSchema,
    await callRemote(page, BOARD_REMOTE, "getBoard", projectId),
  );
  const row = board.changes.flatMap((g) => g.rows).find((r) => r.name === name);
  if (row === undefined) throw new Error(`no board row ${name}`);
  return row.updatedAt;
}

/**
 * Calls the board remote `name` (`getBoard`, `startChange`, `pauseChange`) from the page; resolves
 * to the rejection's status and message, or null when the call succeeds.
 */
export async function boardFailure(
  page: Page,
  name: "getBoard" | "startChange" | "pauseChange",
  arg: string | { projectId: string; changeId: string },
): Promise<{ status: unknown; message: unknown } | null> {
  await whenHydrated(page);
  return page.evaluate(
    async (call: { module: string; name: string; arg: typeof arg }) => {
      const loaded: unknown = await import(call.module);
      const fn: unknown =
        typeof loaded === "object" && loaded !== null
          ? Object.getOwnPropertyDescriptor(loaded, call.name)?.value
          : undefined;
      if (typeof fn !== "function") throw new Error(`missing ${call.name}`);
      try {
        await Reflect.apply(fn, undefined, [call.arg]);
        return null;
      } catch (e: unknown) {
        const field = (source: unknown, key: string): unknown =>
          typeof source === "object" && source !== null
            ? Object.getOwnPropertyDescriptor(source, key)?.value
            : undefined;
        const body = field(e, "body");
        return { status: field(e, "status"), message: field(body ?? e, "message") };
      }
    },
    { module: BOARD_REMOTE, name, arg },
  );
}

const NOTIFICATIONS = "/src/lib/features/notifications/remote/notifications.remote.ts";

export interface WaitingRow {
  projectId: string;
  requestId: string;
  ask: string;
  whyNow: string;
  round?: number;
}

/** Stores a waiting request and announces it as opened. */
export async function seedWaitingRequest(page: Page, row: WaitingRow): Promise<void> {
  await seed(page, "seedWaitingRequest", row);
}

/** Whether the server holds an open newly-waiting feed for the project. */
export async function feedActive(page: Page, projectId: string): Promise<boolean> {
  return v.parse(v.boolean(), await seed(page, "feedActive", { projectId }));
}

/** Calls the `newlyWaiting` live query from the page; resolves to the rejection's status, if any. */
export async function newlyWaitingStatus(page: Page, projectId: string): Promise<number> {
  await whenHydrated(page);
  return page.evaluate(
    async (call: { module: string; id: string }): Promise<number> => {
      const loaded: unknown = await import(call.module);
      const fn: unknown = Reflect.get(Object(loaded), "newlyWaiting");
      if (typeof fn !== "function") throw new Error("newlyWaiting is not exported");
      try {
        await Reflect.apply(fn, undefined, [{ projectId: call.id, leaseId: "e2e-status" }]);
        return 0;
      } catch (cause) {
        const status: unknown = Reflect.get(Object(cause), "status");
        return typeof status === "number" ? status : -1;
      }
    },
    { module: NOTIFICATIONS, id: projectId },
  );
}

const seededChatSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededChat = v.InferOutput<typeof seededChatSchema>;

export async function seedChat(page: Page, chat: ChatSeedArg): Promise<SeededChat> {
  return v.parse(seededChatSchema, await seed(page, "seedChat", chat));
}

/** Posts one more message, into the thread of the Shaping `thread` if given; returns its id. */
export async function chatPost(
  page: Page,
  input: { projectId: string; author: "user" | "orchestrator"; text: string; thread?: string },
): Promise<string> {
  return v.parse(v.string(), await seed(page, "chatPost", input));
}

export async function chatRoute(
  page: Page,
  input: { projectId: string; messageId: string; decision: "reply" | "command" | "shape" },
): Promise<void> {
  await seed(page, "chatRoute", input);
}

export async function chatAnswerRequest(
  page: Page,
  input: { projectId: string; requestId: string },
): Promise<void> {
  await seed(page, "chatAnswerRequest", input);
}

/** Opens a question about the named change; returns the request id. */
export async function chatOpenRequest(
  page: Page,
  input: { projectId: string; change: string },
): Promise<string> {
  return v.parse(v.string(), await seed(page, "chatOpenRequest", input));
}

/** Opens a blocking question about the Shaping, citing the change; returns the request id. */
export async function shapingOpenRequest(
  page: Page,
  input: { projectId: string; shapingId: string; changeId: string },
): Promise<string> {
  return v.parse(v.string(), await seed(page, "shapingOpenRequest", input));
}

export async function chatRemoveProject(page: Page, input: { projectId: string }): Promise<void> {
  await seed(page, "chatRemoveProject", input);
}

export async function chatMergeChange(
  page: Page,
  input: { projectId: string; changeId: string },
): Promise<void> {
  await seed(page, "chatMergeChange", input);
}

export type ChatCalls = {
  listMessages: number;
  resolveMany: number;
  forgeLists: number;
  related: number;
  versions: number;
};

/** Chat reads since the last reset; a delta of two reads proves how many a render made. */
export async function chatCalls(page: Page): Promise<ChatCalls> {
  return v.parse(
    v.object({
      listMessages: v.number(),
      resolveMany: v.number(),
      forgeLists: v.number(),
      related: v.number(),
      versions: v.number(),
    }),
    await seed(page, "chatCalls"),
  );
}

const seededTimelineSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededTimeline = v.InferOutput<typeof seededTimelineSchema>;

export type TimelineScenario =
  | "running"
  | "loop"
  | "units"
  | "paused"
  | "idle"
  | "activity"
  | "shaping"
  | "shaping-rounds"
  | "shaping-approved"
  | "shaping-failed"
  | "large";

/** Seeds one timeline scenario; call `resetFixture` before seeding another one. */
export async function seedTimeline(
  page: Page,
  scenario: TimelineScenario,
): Promise<SeededTimeline> {
  return v.parse(seededTimelineSchema, await seed(page, "seedTimeline", { scenario }));
}

/** Drives the scripted agent of a seeded session; each step is stored when this resolves. */
export async function driveSession(
  page: Page,
  sessionId: string,
  updates: SessionStep[],
): Promise<void> {
  await seed(page, "driveSession", { sessionId, updates });
}

export async function driveChange(
  page: Page,
  changeId: string,
  to: "next-phase" | "merge",
): Promise<void> {
  await seed(page, "driveChange", { changeId, to });
}

export async function driveShaping(page: Page, shapingId: string, progress: string): Promise<void> {
  await seed(page, "driveShaping", { shapingId, progress });
}

/** Timeline service calls since the last reset; a delta of two reads proves what an action cost. */
export async function timelineCalls(page: Page): Promise<{ reads: number; versions: number }> {
  return v.parse(
    v.object({ reads: v.number(), versions: v.number() }),
    await seed(page, "timelineCalls"),
  );
}
