import type { ForgeErrorCode } from "@livespec/contracts";
import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";

const REMOTE = "/src/lib/features/dev-fixture/remote/fixture.remote.ts";
const ITEM = "/src/lib/features/dialogs/remote/item.remote.ts";
const SPECS_REMOTE = "/src/lib/features/specs/remote/specs.remote.ts";
const DRAFT = "/src/lib/features/dialogs/remote/draft.remote.ts";
const HOOK = "/src/lib/features/dialogs/hooks/use-stack-versions.svelte.ts";
const USAGE = "/src/lib/features/usage/remote/usage.remote.ts";

export type SettingsVariant =
  "skills-imported" | "skill-changed" | "spec-init-available" | "dsn-stored";

/** The argument shapes the remote functions take; all survive JSON. */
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
  | { projectId: string; changeId: string; issue: number }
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
  | { projectId: string; author: "user" | "orchestrator"; text: string }
  | { projectId: string; messageId: string; decision: "reply" | "command" | "shape" }
  | { projectId: string; requestId: string }
  | { projectId: string; change: string }
  | { projectId: string; changeId: string }
  | { projectId: string; leaseId: string };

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
  | "two-reviews"
  | "linked-issue";

type SpecDeltaOp = "change-requirement" | "add-term";

type RemoteCall = {
  module: string;
  name: string;
  /** The arguments as JSON. */
  args: string;
  catching: boolean;
};

/** Waits until the root layout has hydrated: a navigation resolves before that. */
export async function whenHydrated(screen: WebScreen): Promise<void> {
  await screen.locator("html[data-hydrated]").waitFor({ state: "attached" });
}

/** Waits until the top dialog scope is active and has a binding, so a shortcut press lands once. */
export async function whenShortcutScope(screen: WebScreen, scope: string): Promise<void> {
  await screen.locator(`html[data-shortcuts-scope="${scope}"]`).waitFor({ state: "attached" });
}

type RemoteOutcome = { value?: string; failure?: { status?: number; message?: string } };

/**
 * Calls the remote function `name` exported by `module` inside the screen, so it goes through the
 * app's own client. The module is untyped at runtime, hence the checks on what the import yields.
 * With `catching`, a rejection becomes `failure`; without it, it fails the test.
 */
async function invokeRemote(screen: WebScreen, call: RemoteCall): Promise<RemoteOutcome> {
  await whenHydrated(screen);
  return screen.evaluate(async (request: RemoteCall): Promise<RemoteOutcome> => {
    // the page function is serialised, so it cannot call helpers from this module
    const field = (source: unknown, key: string): unknown =>
      typeof source === "object" && source !== null
        ? Object.getOwnPropertyDescriptor(source, key)?.value
        : undefined;
    const loaded: unknown = await import(
      /* @vite-ignore */ new URL(request.module, location.href).href
    );
    const fn = field(loaded, request.name);
    if (typeof fn !== "function") {
      throw new Error(`${request.module} has no function ${request.name}`);
    }
    try {
      const result: unknown = await Reflect.apply(fn, undefined, JSON.parse(request.args));
      return result === undefined ? {} : { value: JSON.stringify(result) };
    } catch (cause) {
      if (!request.catching) throw cause;
      const status = field(cause, "status");
      const message = field(field(cause, "body") ?? cause, "message");
      return {
        failure: {
          ...(typeof status === "number" ? { status } : {}),
          ...(typeof message === "string" ? { message } : {}),
        },
      };
    }
  }, call);
}

/** Resolves to what the remote function returns. */
async function callRemote(
  screen: WebScreen,
  module: string,
  name: string,
  ...args: RemoteArg[]
): Promise<unknown> {
  const call = { module, name, args: JSON.stringify(args), catching: false };
  const { value } = await invokeRemote(screen, call);
  return value === undefined ? undefined : (JSON.parse(value) as unknown);
}

/** Resolves to the rejection's status and message, or null when the call succeeds. */
async function failureOf(
  screen: WebScreen,
  module: string,
  name: string,
  arg: RemoteArg,
): Promise<{ status: unknown; message: unknown } | null> {
  const call = { module, name, args: JSON.stringify([arg]), catching: true };
  const { failure } = await invokeRemote(screen, call);
  return failure === undefined ? null : { status: failure.status, message: failure.message };
}

/** The HTTP status of the error the remote rejects with, 0 when it resolves, -1 without a status. */
async function statusOf(
  screen: WebScreen,
  module: string,
  name: string,
  arg: RemoteArg,
): Promise<number> {
  const failure = await failureOf(screen, module, name, arg);
  if (failure === null) return 0;
  return typeof failure.status === "number" ? failure.status : -1;
}

/** Whether the screen has loaded no page yet: its first tab is not open, or it is blank. */
async function isBlank(screen: WebScreen): Promise<boolean> {
  try {
    return (await screen.url()) === "about:blank";
  } catch (cause) {
    if (Object(cause).code === "APP_NOT_OPEN") return true;
    throw cause;
  }
}

/** The page must have loaded an app URL first so the dynamic imports resolve against the dev server. */
export async function ensureApp(screen: WebScreen): Promise<void> {
  if (await isBlank(screen)) await screen.navigate("/");
}

export async function resetFixture(screen: WebScreen): Promise<void> {
  await ensureApp(screen);
  await callRemote(screen, REMOTE, "resetFixture");
}

export async function setRelatedRows(screen: WebScreen, id: string, count: number): Promise<void> {
  await callRemote(screen, REMOTE, "setRelatedRows", { id, count });
}

export async function fixtureLoads(screen: WebScreen): Promise<number> {
  return v.parse(v.number(), await callRemote(screen, REMOTE, "fixtureLoads"));
}

export async function bumpFixture(screen: WebScreen, id: string): Promise<void> {
  await callRemote(screen, REMOTE, "bumpFixture", id);
}

export async function removeFixture(screen: WebScreen, id: string): Promise<void> {
  await callRemote(screen, REMOTE, "removeFixture", id);
}

/** Bumps the item and reconnects, via `.updates()`, every stream the page's dialog stack watches. */
export async function editFixture(screen: WebScreen, id: string): Promise<void> {
  await whenHydrated(screen);
  await screen.evaluate(
    async (call: { fixture: string; items: string; hook: string; id: string }) => {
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

      const items: unknown = await import(/* @vite-ignore */ call.items);
      const fixture: unknown = await import(/* @vite-ignore */ call.fixture);
      const hook: unknown = await import(/* @vite-ignore */ call.hook);
      const streams = fn(hook, "currentWatchArgs")();
      if (!Array.isArray(streams)) throw new Error("currentWatchArgs did not return an array");
      const pending = fn(fixture, "editFixture")(call.id);
      const watchItems = fn(items, "watchItems");
      await fn(pending, "updates")(...streams.map((args: unknown) => watchItems(args)));
      return null;
    },
    { fixture: REMOTE, items: ITEM, hook: HOOK, id },
  );
}

/** Creates the docs-less project `acme/<repo>` (default `demo`); returns its id. */
export async function seedProject(screen: WebScreen, repo?: string): Promise<string> {
  await ensureApp(screen);
  const id = await (repo === undefined
    ? callRemote(screen, REMOTE, "seedProject")
    : callRemote(screen, REMOTE, "seedProject", { repo }));
  return v.parse(v.string(), id);
}

/** Seeds the Specs fixture on project `acme/<repo>` (default `demo`); returns the project id. */
export async function seedSpecs(screen: WebScreen, repo?: string): Promise<string> {
  await ensureApp(screen);
  const id = await (repo === undefined
    ? callRemote(screen, REMOTE, "seedSpecs")
    : callRemote(screen, REMOTE, "seedSpecs", { repo }));
  return v.parse(v.string(), id);
}

export async function addCapabilities(
  screen: WebScreen,
  projectId: string,
  count: number,
  requirements: number,
): Promise<string[]> {
  const ids = await callRemote(screen, REMOTE, "addCapabilities", {
    projectId,
    count,
    requirements,
  });
  return v.parse(v.array(v.string()), ids);
}

export async function writeSpecDelta(
  screen: WebScreen,
  projectId: string,
  change: string,
  op: SpecDeltaOp,
  target: string,
  apply: boolean,
): Promise<void> {
  await callRemote(screen, REMOTE, "writeSpecDelta", { projectId, change, op, target, apply });
}

/** Calls the `getSpecs` query from the page; resolves to the rejection's status and message, if any. */
export async function getSpecsFailure(
  screen: WebScreen,
  projectId: string,
): Promise<{ status: unknown; message: unknown } | null> {
  return failureOf(screen, SPECS_REMOTE, "getSpecs", projectId);
}

export async function setAttention(
  screen: WebScreen,
  projectId: string,
  count: number,
): Promise<void> {
  await callRemote(screen, REMOTE, "setAttention", { projectId, count });
}

export async function liveSubscribers(screen: WebScreen): Promise<number> {
  return v.parse(v.number(), await callRemote(screen, REMOTE, "liveSubscribers"));
}

export async function saveDraft(screen: WebScreen, key: string, value: DraftValue): Promise<void> {
  await callRemote(screen, DRAFT, "saveDraft", { key, value });
}

export async function getDraft(screen: WebScreen, key: string): Promise<unknown> {
  return callRemote(screen, DRAFT, "getDraft", key);
}

/** Client-side navigation through kit's own anchor handling, so history grows like a user click. */
export async function navigateInApp(screen: WebScreen, href: string): Promise<void> {
  await whenHydrated(screen);
  await screen.evaluate((target: string) => {
    const anchor = document.createElement("a");
    anchor.href = target;
    anchor.textContent = "e2e-nav";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    return null;
  }, href);
}

async function seed(screen: WebScreen, name: string, ...args: RemoteArg[]): Promise<unknown> {
  await ensureApp(screen);
  return callRemote(screen, REMOTE, name, ...args);
}

export async function seedAccounts(
  screen: WebScreen,
  accounts: { github: string[]; gitea: string[]; ghFails?: ForgeErrorCode },
): Promise<void> {
  await seed(screen, "seedAccounts", accounts);
}

export async function seedConnection(
  screen: WebScreen,
  connection: { ref: string; scopes: string[]; checkFails?: ForgeErrorCode },
): Promise<void> {
  await seed(screen, "seedConnection", connection);
}

export async function seedRepositories(
  screen: WebScreen,
  input: { connection: string; repos: { name: string; push?: boolean; issues?: boolean }[] },
): Promise<void> {
  await seed(screen, "seedRepositories", input);
}

export async function seedClone(screen: WebScreen, behaviour: string): Promise<void> {
  await seed(screen, "seedClone", { behaviour });
}

export async function releaseClone(screen: WebScreen): Promise<void> {
  await seed(screen, "releaseClone");
}

export async function seedOrchestratorModel(screen: WebScreen, modelId: string): Promise<void> {
  await seed(screen, "seedOrchestratorModel", { modelId });
}

export async function seedEnvironment(screen: WebScreen, gitVersion: string | null): Promise<void> {
  await seed(screen, "seedEnvironment", { gitVersion });
}

export async function fixtureCounters(screen: WebScreen): Promise<FixtureCounters> {
  return v.parse(
    v.object({
      ghCalls: v.number(),
      scopeChecks: v.number(),
      tokenReads: v.number(),
      projectLists: v.number(),
      forgeLists: v.number(),
    }),
    await seed(screen, "fixtureCounters"),
  );
}

export async function seedProjects(screen: WebScreen, count: number): Promise<void> {
  await seed(screen, "seedProjects", { count });
}

const seededUsageSchema = v.object({
  projects: v.array(v.object({ id: v.string(), name: v.string() })),
  changes: v.array(v.object({ id: v.string(), name: v.string(), projectId: v.string() })),
});

export type SeededUsage = v.InferOutput<typeof seededUsageSchema>;

export async function seedUsage(screen: WebScreen, days?: 1 | 20): Promise<SeededUsage> {
  await ensureApp(screen);
  const json = await callRemote(
    screen,
    REMOTE,
    "seedUsage",
    ...(days === undefined ? [] : [{ days }]),
  );
  return v.parse(seededUsageSchema, JSON.parse(v.parse(v.string(), json)));
}

export async function usageCalls(screen: WebScreen): Promise<number> {
  return v.parse(v.number(), await callRemote(screen, REMOTE, "usageCalls"));
}

/** The HTTP status of the error `getUsageCosts` rejects with, or 0 when it resolves. */
export async function getUsageCostsStatus(
  screen: WebScreen,
  arg: { window: string; timeZone: string; groupBy: string },
): Promise<number> {
  await ensureApp(screen);
  return statusOf(screen, USAGE, "getUsageCosts", arg);
}

const seededSettingsSchema = v.object({
  projectId: v.string(),
  heldProjectId: v.string(),
  skillFolders: v.object({ pair: v.string(), empty: v.string(), outside: v.string() }),
  servers: v.array(v.string()),
});

export type SeededSettings = v.InferOutput<typeof seededSettingsSchema>;

export async function seedSettings(
  screen: WebScreen,
  options: { rows?: 1 | 20; variant?: SettingsVariant } = {},
): Promise<SeededSettings> {
  await ensureApp(screen);
  const json = await callRemote(screen, REMOTE, "seedSettings", options);
  return v.parse(seededSettingsSchema, JSON.parse(v.parse(v.string(), json)));
}

/** Stores a failed `fixture.effect` (the dev fixture handler succeeds on retry). */
export async function seedFailedEffect(
  screen: WebScreen,
  effect: { key: string; lastError: string },
): Promise<void> {
  await ensureApp(screen);
  await callRemote(screen, REMOTE, "seedFailedEffect", effect);
}

/** Total read calls the settings services served since the last reset. */
export async function settingsCalls(screen: WebScreen): Promise<number> {
  return v.parse(v.number(), await callRemote(screen, REMOTE, "settingsCalls"));
}

const seededBoardSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededBoard = v.InferOutput<typeof seededBoardSchema>;

export async function seedBoard(
  screen: WebScreen,
  scenario: BoardScenario,
  count?: number,
): Promise<SeededBoard> {
  const arg = count === undefined ? { scenario } : { scenario, count };
  return v.parse(seededBoardSchema, await callRemote(screen, REMOTE, "seedBoard", arg));
}

export async function setBoardSignal(
  screen: WebScreen,
  target: { projectId: string; changeId?: string; shapingId?: string; reasons: SignalReason[] },
): Promise<void> {
  await callRemote(screen, REMOTE, "setBoardSignal", target);
}

export async function linkBoardIssue(
  screen: WebScreen,
  input: { projectId: string; changeId: string; issue: number },
): Promise<void> {
  await callRemote(screen, REMOTE, "linkBoardIssue", input);
}

/** Creates a not-started change with a unique key; returns its id. */
export async function addBoardChange(
  screen: WebScreen,
  projectId: string,
  name: string,
): Promise<string> {
  return v.parse(
    v.string(),
    await callRemote(screen, REMOTE, "addBoardChange", { projectId, name }),
  );
}

export async function boardCalls(screen: WebScreen): Promise<{ reads: number; versions: number }> {
  return v.parse(
    v.object({ reads: v.number(), versions: v.number() }),
    await callRemote(screen, REMOTE, "boardCalls"),
  );
}

const BOARD_REMOTE = "/src/lib/features/board/remote/board.remote.ts";

const boardRowSchema = v.object({ name: v.string(), updatedAt: v.string() });
const boardViewSchema = v.object({
  changes: v.array(v.object({ rows: v.array(boardRowSchema) })),
});

/** The ISO `updatedAt` of the change row `name`, read through `getBoard` in the screen. */
export async function boardRowUpdatedAt(
  screen: WebScreen,
  projectId: string,
  name: string,
): Promise<string> {
  const board = v.parse(
    boardViewSchema,
    await callRemote(screen, BOARD_REMOTE, "getBoard", projectId),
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
  screen: WebScreen,
  name: "getBoard" | "startChange" | "pauseChange",
  arg: string | { projectId: string; changeId: string },
): Promise<{ status: unknown; message: unknown } | null> {
  return failureOf(screen, BOARD_REMOTE, name, arg);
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
export async function seedWaitingRequest(screen: WebScreen, row: WaitingRow): Promise<void> {
  await seed(screen, "seedWaitingRequest", row);
}

/** Whether the server holds an open newly-waiting feed for the project. */
export async function feedActive(screen: WebScreen, projectId: string): Promise<boolean> {
  return v.parse(v.boolean(), await seed(screen, "feedActive", { projectId }));
}

/** Calls the `newlyWaiting` live query from the page; resolves to the rejection's status, if any. */
export async function newlyWaitingStatus(screen: WebScreen, projectId: string): Promise<number> {
  return statusOf(screen, NOTIFICATIONS, "newlyWaiting", { projectId, leaseId: "e2e-status" });
}

const seededChatSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededChat = v.InferOutput<typeof seededChatSchema>;

export async function seedChat(screen: WebScreen, chat: ChatSeedArg): Promise<SeededChat> {
  return v.parse(seededChatSchema, await seed(screen, "seedChat", chat));
}

/** Posts one more message; returns its id. */
export async function chatPost(
  screen: WebScreen,
  input: { projectId: string; author: "user" | "orchestrator"; text: string },
): Promise<string> {
  return v.parse(v.string(), await seed(screen, "chatPost", input));
}

export async function chatRoute(
  screen: WebScreen,
  input: { projectId: string; messageId: string; decision: "reply" | "command" | "shape" },
): Promise<void> {
  await seed(screen, "chatRoute", input);
}

export async function chatAnswerRequest(
  screen: WebScreen,
  input: { projectId: string; requestId: string },
): Promise<void> {
  await seed(screen, "chatAnswerRequest", input);
}

/** Opens a question about the named change; returns the request id. */
export async function chatOpenRequest(
  screen: WebScreen,
  input: { projectId: string; change: string },
): Promise<string> {
  return v.parse(v.string(), await seed(screen, "chatOpenRequest", input));
}

export async function chatRemoveProject(
  screen: WebScreen,
  input: { projectId: string },
): Promise<void> {
  await seed(screen, "chatRemoveProject", input);
}

export async function chatMergeChange(
  screen: WebScreen,
  input: { projectId: string; changeId: string },
): Promise<void> {
  await seed(screen, "chatMergeChange", input);
}

export type ChatCalls = {
  listMessages: number;
  resolveMany: number;
  forgeLists: number;
  related: number;
  versions: number;
};

/** Chat reads since the last reset; a delta of two reads proves how many a render made. */
export async function chatCalls(screen: WebScreen): Promise<ChatCalls> {
  return v.parse(
    v.object({
      listMessages: v.number(),
      resolveMany: v.number(),
      forgeLists: v.number(),
      related: v.number(),
      versions: v.number(),
    }),
    await seed(screen, "chatCalls"),
  );
}
