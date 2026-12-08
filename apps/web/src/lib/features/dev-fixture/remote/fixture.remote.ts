import { error } from "@sveltejs/kit";
import { command, getRequestEvent, requested } from "$app/server";
import { dev } from "$app/env";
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
import { EventBusToken, IdGeneratorToken, ProjectsToken } from "#lib/server/composition/tokens.ts";
import { fixtureHandles } from "../server/handles.ts";

// Dev-only commands for the e2e tests; every one answers 404 outside `dev`.
const LIVE_RECONNECT_LIMIT = 16;
const fixtureId = pipe(string(), regex(/^[a-z0-9-]+$/));
const attentionArgs = object({
  projectId: pipe(string(), minLength(1)),
  count: pipe(number(), integer(), minValue(0), maxValue(1000)),
});

function devOnly(): void {
  if (!dev) error(404);
}

export const seedProject = command(async () => {
  devOnly();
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

export const setAttention = command(attentionArgs, async ({ projectId, count }) => {
  devOnly();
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
  devOnly();
  fixtureHandles().source.bump(id);
});

export const removeFixture = command(fixtureId, async (id) => {
  devOnly();
  fixtureHandles().source.remove(id);
});

export const resetFixture = command(async () => {
  devOnly();
  fixtureHandles().source.reset();
});

/** Bumps the item, then reconnects the `watchItems` streams the client asked for via `.updates()`. */
export const editFixture = command(fixtureId, async (id) => {
  devOnly();
  fixtureHandles().source.bump(id);
  await requested(watchItems, LIVE_RECONNECT_LIMIT).reconnectAll();
});

export const liveSubscribers = command(async () => {
  devOnly();
  return fixtureHandles().source.watchers();
});
