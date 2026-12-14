import { error } from "@sveltejs/kit";
import { command, getRequestEvent, requested } from "$app/server";
import { parseId, type ProjectId } from "@livespec/contracts";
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
  ChangesToken,
  DurableDocsToken,
  EventBusToken,
  IdGeneratorToken,
  ProjectsToken,
} from "#lib/server/composition/tokens.ts";
import { fixtureHandles } from "../server/handles.ts";
import {
  addCapabilities as addCapabilitiesTo,
  addCapabilitiesArgs,
  seedSpecs as seedSpecsOn,
  seedSpecsArgs,
  writeSpecDelta as writeSpecDeltaTo,
  writeSpecDeltaArgs,
  type SpecsSeedDeps,
} from "../server/specs-seed.ts";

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

/** Creates or reuses the project `acme/<repo>`; returns its id. */
async function ensureProject(repo: string): Promise<ProjectId> {
  const projects = getRequestEvent().locals.scope.resolve(ProjectsToken);
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: repo },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
  });
  if (added.ok) return added.value.id;
  if (added.error.code !== "project-exists") throw new Error(added.error.message);
  const existing = (await projects.list()).find(
    (p) => p.repo.owner === "acme" && p.repo.name === repo,
  );
  if (existing === undefined) throw new Error("seeded project vanished");
  return existing.id;
}

function specsDeps(): SpecsSeedDeps {
  const { scope } = getRequestEvent().locals;
  return { changes: scope.resolve(ChangesToken), docs: scope.resolve(DurableDocsToken) };
}

function projectIdOf(raw: string): ProjectId {
  const id = parseId("project", raw);
  if (!id.ok) error(400, "Bad project id");
  return id.value;
}

/** A project with no docs (`acme/<repo>`, default `demo`). */
export const seedProject = command(seedSpecsArgs, async (args) =>
  ensureProject(args?.repo ?? "demo"),
);

export const seedSpecs = command(seedSpecsArgs, async (args) => {
  const projectId = await ensureProject(args?.repo ?? "demo");
  await seedSpecsOn(specsDeps(), projectId);
  return projectId;
});

export const addCapabilities = command(addCapabilitiesArgs, async (args) => {
  return addCapabilitiesTo(specsDeps(), projectIdOf(args.projectId), args);
});

export const writeSpecDelta = command(writeSpecDeltaArgs, async (args) => {
  await writeSpecDeltaTo(specsDeps(), projectIdOf(args.projectId), args);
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

export const resetFixture = command(async () => {
  fixtureHandles().source.reset();
});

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
