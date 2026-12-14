import { error } from "@sveltejs/kit";
import { command, getRequestEvent, requested } from "$app/server";
import { parseId } from "@livespec/contracts";
import {
  integer,
  minValue,
  number,
  object,
  pipe,
  regex,
  string,
  minLength,
  maxValue,
} from "valibot";
import { watchItems } from "#lib/features/dialogs/index.ts";
import {
  ConnectionsViewToken,
  EventBusToken,
  IdGeneratorToken,
  ModelPoolsToken,
  ProjectsToken,
  RepositorySearchToken,
} from "#lib/server/composition/tokens.ts";
import {
  seedAccountsSchema,
  seedCloneSchema,
  seedConnectionSchema,
  seedEnvironmentSchema,
  seedOrchestratorModelSchema,
  seedProjectsSchema,
  seedRepositoriesSchema,
} from "../schemas/seed.ts";
import { resetFixtureState } from "../server/fixture-reset.ts";
import { parseBehaviour } from "../server/git-fixture.ts";
import { fixtureHandles } from "../server/handles.ts";

// Commands for the e2e tests; the module is only part of the dev server build (`#dev-extensions`).
const LIVE_RECONNECT_LIMIT = 16;
const fixtureId = pipe(string(), regex(/^[a-z0-9-]+$/));
const attentionArgs = object({
  projectId: pipe(string(), minLength(1)),
  count: pipe(number(), integer(), minValue(0), maxValue(1000)),
});

const relatedArgs = object({
  id: fixtureId,
  count: pipe(number(), integer(), minValue(0), maxValue(50)),
});

export const seedProject = command(async () => {
  const projects = getRequestEvent().locals.scope.resolve(ProjectsToken);
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: "demo" },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
  });
  if (added.ok) return added.value.id;
  if (added.error.code !== "project-exists") throw new Error(added.error.message);
  const existing = (await projects.list()).find(
    (p) => p.repo.owner === "acme" && p.repo.name === "demo",
  );
  if (existing === undefined) throw new Error("seeded project vanished");
  return existing.id;
});

/**
 * Stores projects without cloning them: `count` projects `acme/bulk-<n>` (for list-size checks)
 * and the named `repositories` on github.com with their connection reference.
 */
export const seedProjects = command(seedProjectsSchema, async ({ count, repositories }) => {
  const projects = getRequestEvent().locals.scope.resolve(ProjectsToken);
  const wanted = [
    ...Array.from({ length: count ?? 0 }, (_, n) => ({
      owner: "acme",
      name: `bulk-${n + 1}`,
      connection: "conn-1",
    })),
    ...(repositories ?? []).map((r) => {
      const [owner = "", name = ""] = r.name.split("/");
      return { owner, name, connection: r.connection };
    }),
  ];
  for (const { owner, name, connection } of wanted) {
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner, name },
      integrationBranch: "main",
      connection,
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok && added.error.code !== "project-exists") throw new Error(added.error.message);
  }
});

export const setAttention = command(attentionArgs, async ({ projectId, count }) => {
  const id = parseId("project", projectId);
  if (!id.ok) error(400, "Bad project id");
  const scope = getRequestEvent().locals.scope;
  fixtureHandles().attention.set(id.value, count);
  await scope.resolve(EventBusToken).publish([
    {
      id: scope.resolve(IdGeneratorToken).next("event"),
      type: "request.opened",
      occurredAt: new Date(),
      projectId: id.value,
      payload: { requestId: scope.resolve(IdGeneratorToken).next("request"), kind: "question" },
    },
  ]);
});

export const bumpFixture = command(fixtureId, async (id) => {
  fixtureHandles().source.bump(id);
});

export const removeFixture = command(fixtureId, async (id) => {
  fixtureHandles().source.remove(id);
});

/** The seed commands change adapters that exist only under `LIVESPEC_DEV_FIXTURE=1`. */
function requireFixtures(): ReturnType<typeof fixtureHandles> {
  if (!fixtureHandles().active) {
    error(
      500,
      "Fixtures are off: start the dev server with LIVESPEC_DEV_FIXTURE=1 (a dev server already on this port was started without it)",
    );
  }
  return fixtureHandles();
}

export const resetFixture = command(async () => {
  const handles = fixtureHandles();
  handles.source.reset();
  if (!handles.active) return;
  await resetFixtureState(getRequestEvent().locals.scope, handles);
});

export const seedAccounts = command(seedAccountsSchema, async (accounts) => {
  requireFixtures().forge.seedAccounts(accounts);
});

/**
 * Sets what the account's token reports and connects it (the account must be seeded). A new
 * connection is scope-checked once; changing the seed of an existing one leaves its stored report
 * for the user's Check again.
 */
export const seedConnection = command(seedConnectionSchema, async (input) => {
  const { forge } = requireFixtures();
  forge.setScopes(input.ref, input.scopes);
  forge.failCheck(input.ref, input.checkFails);
  const view = getRequestEvent().locals.scope.resolve(ConnectionsViewToken);
  if ((await view.list()).connections.some((c) => c.ref === input.ref)) return;
  const connected = await view.connect(input.ref);
  if (!connected.ok) throw new Error(`seedConnection: ${connected.error.message}`);
});

export const seedRepositories = command(seedRepositoriesSchema, async (input) => {
  const { forge, git } = requireFixtures();
  const search = getRequestEvent().locals.scope.resolve(RepositorySearchToken);
  for (const url of forge.addRepositories(input.connection, input.repos)) git.know(url);
  search.invalidate(input.connection);
  if (input.afterListing === undefined) return;
  // Cache the listing as it is now, then create the rest on the forge behind the cache.
  await search.search({ connection: input.connection, text: "" });
  for (const url of forge.addRepositories(input.connection, input.afterListing)) git.know(url);
});

export const seedClone = command(seedCloneSchema, async ({ behaviour, later }) => {
  const { git } = requireFixtures();
  git.setBehaviour(
    parseBehaviour(behaviour),
    later === undefined ? undefined : parseBehaviour(later),
  );
});

export const releaseClone = command(async () => {
  requireFixtures().git.release();
});

export const seedOrchestratorModel = command(seedOrchestratorModelSchema, async ({ modelId }) => {
  const { models } = requireFixtures();
  models.add(modelId);
  const added = await getRequestEvent()
    .locals.scope.resolve(ModelPoolsToken)
    .addOrchestratorModel(modelId);
  if (!added.ok && added.error.code !== "model-exists") {
    throw new Error(`seedOrchestratorModel: ${added.error.message}`);
  }
});

export const seedEnvironment = command(seedEnvironmentSchema, async ({ gitVersion }) => {
  requireFixtures().environment.setGitOutput(gitVersion);
});

export const fixtureCounters = command(async () => requireFixtures().counters.snapshot());

/** Bumps the item, then reconnects the `watchItems` streams the client asked for via `.updates()`. */
export const editFixture = command(fixtureId, async (id) => {
  fixtureHandles().source.bump(id);
  await requested(watchItems, LIVE_RECONNECT_LIMIT).reconnectAll();
});

export const liveSubscribers = command(async () => {
  return fixtureHandles().source.watchers();
});

export const setRelatedRows = command(relatedArgs, async ({ id, count }) => {
  fixtureHandles().source.setRelated(id, count);
});

export const fixtureLoads = command(async () => {
  return fixtureHandles().source.loads();
});
