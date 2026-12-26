import { error } from "@sveltejs/kit";
import { command, getRequestEvent, requested } from "$app/server";
import { parseId, type ProjectId } from "@livespec/contracts";
import {
  integer,
  literal,
  minValue,
  optional,
  union,
  number,
  object,
  pipe,
  regex,
  string,
  minLength,
  maxValue,
  picklist,
} from "valibot";
import { getItem, watchItems } from "#lib/features/dialogs/index.ts";
import {
  ChangesToken,
  ClockToken,
  StoreToken,
  ConnectionsViewToken,
  DurableDocsToken,
  BrowserFeedsToken,
  EventBusToken,
  IdGeneratorToken,
  ModelPoolsToken,
  ProjectsToken,
  OrchestratorToken,
  RepositorySearchToken,
  RequestsToken,
  RoutingLogToken,
  UserAnswersToken,
} from "#lib/server/composition/tokens.ts";
import {
  chatAnswerRequestSchema,
  chatAskSchema,
  chatForgeItemSchema,
  chatMergeChangeSchema,
  chatOpenRequestSchema,
  chatPostSchema,
  chatRemoveProjectSchema,
  chatRouteSchema,
  seedChatSchema,
  shapingOpenRequestSchema,
} from "../schemas/chat-seed.ts";
import {
  driveRequestSchema,
  requestRoundsSchema,
  seedRequestSchema,
} from "../schemas/request-seed.ts";
import { scorePoolModelSchema, seedPoolsSchema } from "../schemas/pools-seed.ts";
import {
  addBoardChangeSchema,
  linkBoardIssueSchema,
  seedBoardSchema,
  setBoardSignalSchema,
  setShippingProblemSchema,
  seedAccountsSchema,
  seedCloneSchema,
  seedConnectionSchema,
  seedEnvironmentSchema,
  seedOrchestratorModelSchema,
  seedProjectsSchema,
  seedRepositoriesSchema,
  seedWaitingRequestSchema,
} from "../schemas/seed.ts";
import {
  driveChangeSchema,
  driveSessionSchema,
  driveShapingSchema,
  seedTimelineSchema,
} from "../schemas/timeline-seed.ts";
import { seedBoardScenario } from "../server/board-seed.ts";
import { boardSeedPorts } from "../server/board-seed-ports.ts";
import { mergeChange, unwrap } from "../server/board-seed-steps.ts";
import { changeForgeItemOn, openQuestion, seedChatOn } from "../server/chat-seed.ts";
import { chatSeedPorts, forgeItemChangePorts } from "../server/chat-seed-ports.ts";
import { ensureFixtureModel, seedPoolModel } from "../server/fixture-model.ts";
import { driveRequestOn, requestRoundsOn } from "../server/request-drive.ts";
import { seedRequestScenario } from "../server/request-seed.ts";
import { requestSeedPorts } from "../server/request-seed-ports.ts";
import { seedProjectsOn } from "../server/seed-projects.ts";
import { seedRepositoriesOn } from "../server/seed-repositories.ts";
import { resetStoredFixture } from "../server/pools-reset.ts";
import { poolsSeedPorts, scorePoolModelOn, seedPoolsOn } from "../server/pools-seed.ts";
import { parseBehaviour } from "../server/git-fixture.ts";
import { fixtureHandles } from "../server/handles.ts";
import {
  addCapabilities as addCapabilitiesTo,
  addCapabilitiesArgs,
  seedSpecs as seedSpecsOn,
  repoArgs,
  specsArgs,
  writeSpecDelta as writeSpecDeltaTo,
  writeSpecDeltaArgs,
  type SpecsSeedDeps,
} from "../server/specs-seed.ts";
import { restoreFixturePricing, seedUsageScenario } from "../server/usage-seed.ts";
import { usageSeedPorts } from "../server/usage-seed-ports.ts";
import { seedFailedEffect as seedFailedEffectOn } from "../server/fixture-effects.ts";
import { seedSettingsScenario } from "../server/settings-seed.ts";
import { settingsSeedPorts } from "../server/settings-ports.ts";
import { driveChangeOn, driveSessionOn, driveShapingOn } from "../server/timeline-drive.ts";
import { seedTimelineScenario } from "../server/timeline-seed.ts";
import { timelineSeedPorts } from "../server/timeline-seed-ports.ts";

// Commands for the e2e tests; the module is only part of the dev server build (`#dev-extensions`).
const LIVE_RECONNECT_LIMIT = 16;
const fixtureId = pipe(string(), regex(/^[a-z0-9-]+$/));
const attentionArgs = object({
  projectId: pipe(string(), minLength(1)),
  count: pipe(number(), integer(), minValue(0), maxValue(1000)),
});

const attentionProject = object({ projectId: pipe(string(), minLength(1)) });

const relatedArgs = object({
  id: fixtureId,
  count: pipe(number(), integer(), minValue(0), maxValue(50)),
});

/** Creates or reuses the project `acme/<repo>`; returns its id. */
async function ensureProject(repo: string): Promise<ProjectId> {
  const { scope } = getRequestEvent().locals;
  const projects = scope.resolve(ProjectsToken);
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: repo },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: await ensureFixtureModel(scope.resolve(ModelPoolsToken)),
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
export const seedProject = command(repoArgs, async (args) => ensureProject(args?.repo ?? "demo"));

export const seedSpecs = command(specsArgs, async (args) => {
  const projectId = await ensureProject(args?.repo ?? "demo");
  await seedSpecsOn(specsDeps(), projectId, args?.requirements);
  return projectId;
});

export const addCapabilities = command(addCapabilitiesArgs, async (args) => {
  return addCapabilitiesTo(specsDeps(), projectIdOf(args.projectId), args);
});

export const writeSpecDelta = command(writeSpecDeltaArgs, async (args) => {
  await writeSpecDeltaTo(specsDeps(), projectIdOf(args.projectId), args);
});

export const seedProjects = command(seedProjectsSchema, async (input) => {
  const { scope } = getRequestEvent().locals;
  const model = await ensureFixtureModel(scope.resolve(ModelPoolsToken));
  await seedProjectsOn(scope.resolve(ProjectsToken), input, model);
});

export const setAttention = command(attentionArgs, async ({ projectId, count }) => {
  const { attention } = requireFixtures();
  const id = parseId("project", projectId);
  if (!id.ok) error(400, "Bad project id");
  const scope = getRequestEvent().locals.scope;
  attention.set(id.value, count);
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

/** Stores a waiting request and announces it as opened, like a real request would. */
export const seedWaitingRequest = command(seedWaitingRequestSchema, async (input) => {
  const { waiting } = requireFixtures();
  const projectId = projectIdOf(input.projectId);
  const requestId = parseId("request", input.requestId);
  if (!requestId.ok) error(400, "Bad request id");
  waiting.add(projectId, {
    id: requestId.value,
    round: input.round ?? 1,
    ask: input.ask,
    whyNow: input.whyNow,
  });
  const scope = getRequestEvent().locals.scope;
  await scope.resolve(EventBusToken).publish([
    {
      id: scope.resolve(IdGeneratorToken).next("event"),
      type: "request.opened",
      occurredAt: new Date(),
      projectId,
      payload: { requestId: requestId.value, kind: "question" },
    },
  ]);
});

const requestPorts = () => requestSeedPorts(getRequestEvent().locals.scope, requireFixtures());

/** Seeds a request scenario through the requests services; returns the project id and the ids by name. */
export const seedRequest = command(seedRequestSchema, async ({ scenario }) =>
  seedRequestScenario(requestPorts(), scenario),
);

/** Replies, revises, edits the cited requirement, answers or withdraws while a dialog is open. */
export const driveRequest = command(driveRequestSchema, async (input) => {
  const requestId = parseId("request", input.requestId);
  if (!requestId.ok) error(400, "Bad request id");
  await driveRequestOn(requestPorts(), {
    projectId: projectIdOf(input.projectId),
    requestId: requestId.value,
    step: input.step,
  });
});

/** The stored rounds of a request, with the comments no view shows. */
export const requestRounds = command(requestRoundsSchema, async (input) => {
  const requestId = parseId("request", input.requestId);
  if (!requestId.ok) error(400, "Bad request id");
  return requestRoundsOn(requestPorts(), requestId.value);
});

/** Whether a newly-waiting feed is open for the project (dev only: the lease-release check). */
export const feedActive = command(attentionProject, async ({ projectId }) => {
  requireFixtures();
  return getRequestEvent().locals.scope.resolve(BrowserFeedsToken).active(projectIdOf(projectId));
});

export const bumpFixture = command(fixtureId, async (id) => {
  fixtureHandles().source.bump(id);
});

export const bumpFixturePanel = command(fixtureId, async (id) => {
  fixtureHandles().source.bumpPanel(id);
});

/** Like `editFixture`, and the response also carries the item's new content. */
export const touchFixture = command(fixtureId, async (id) => {
  fixtureHandles().source.bump(id);
  await getItem({ kind: "fixture", id }).refresh();
  await requested(watchItems, LIVE_RECONNECT_LIMIT).reconnectAll();
});

/** Changes nothing and leaves the open streams alone: a command of the page for the banner checks. */
export const pingFixture = command(async () => {});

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

const seedUsageArgs = optional(object({ days: optional(union([literal(1), literal(20)])) }));

/** Seeds the usage scenario (design D11); returns `SeededUsage` as JSON. */
export const seedUsage = command(seedUsageArgs, async (arg) => {
  const handles = fixtureHandles();
  const days = arg?.days;
  const seeded = await seedUsageScenario(
    usageSeedPorts(getRequestEvent().locals.scope),
    days === undefined ? {} : { days },
  );
  for (const [id, target] of seeded.targets) handles.source.setCostTarget(id, target);
  return JSON.stringify({ projects: seeded.projects, changes: seeded.changes });
});

const seedSettingsArgs = optional(
  object({
    rows: optional(union([literal(1), literal(20)])),
    variant: optional(
      picklist(["skills-imported", "skill-changed", "spec-init-available", "dsn-stored"]),
    ),
  }),
);

/** Seeds the settings scenario (design D10); returns `SeededSettings` as JSON. */
export const seedSettings = command(seedSettingsArgs, async (arg) => {
  requireFixtures();
  const seeded = await seedSettingsScenario(settingsSeedPorts(getRequestEvent().locals.scope), {
    ...(arg?.rows === undefined ? {} : { rows: arg.rows }),
    ...(arg?.variant === undefined ? {} : { variant: arg.variant }),
  });
  return JSON.stringify(seeded);
});

/** Seeds a board scenario (design D10); returns the project id and the row ids by name. */
export const seedBoard = command(seedBoardSchema, async (input) => {
  const handles = requireFixtures();
  const scope = getRequestEvent().locals.scope;
  const seeded = await seedBoardScenario(boardSeedPorts(scope, handles), {
    scenario: input.scenario,
    ...(input.count === undefined ? {} : { count: input.count }),
  });
  return { projectId: seeded.projectId, ids: seeded.ids };
});

/** Sets the status signals of one change or Shaping and wakes the board. */
export const setBoardSignal = command(setBoardSignalSchema, async (input) => {
  const handles = requireFixtures();
  const changeId = input.changeId === undefined ? undefined : parseId("change", input.changeId);
  const shapingId = input.shapingId === undefined ? undefined : parseId("shaping", input.shapingId);
  if (changeId?.ok === false || shapingId?.ok === false) error(400, "Bad id");
  await handles.signals.set({
    projectId: projectIdOf(input.projectId),
    ...(changeId?.ok ? { changeId: changeId.value } : {}),
    ...(shapingId?.ok ? { shapingId: shapingId.value } : {}),
    reasons: input.reasons.map((r) => ({
      code: r.code,
      ...(r.detail === undefined ? {} : { detail: r.detail }),
    })),
  });
});

/** Gives a change a shipping problem and wakes the board as a stored shipment does. */
export const setShippingProblem = command(setShippingProblemSchema, async (input) => {
  const handles = requireFixtures();
  const changeId = parseId("change", input.changeId);
  if (!changeId.ok) error(400, "Bad change id");
  await handles.signals.setShippingProblem({
    projectId: projectIdOf(input.projectId),
    changeId: changeId.value,
    message: input.message,
  });
});

/** Creates a not-started change with a unique key; returns its id. */
export const addBoardChange = command(addBoardChangeSchema, async ({ projectId, name }) => {
  requireFixtures();
  const scope = getRequestEvent().locals.scope;
  const created = await scope.resolve(ChangesToken).create(
    {
      projectId: projectIdOf(projectId),
      base: name,
      key: `board:added:${scope.resolve(IdGeneratorToken).next("change")}`,
      priority: "normal",
      dependsOn: [],
      context: { summary: `Fixture change ${name}`, references: [], notes: [] },
    },
    "user",
  );
  if (!created.ok) throw new Error(created.error.message);
  return created.value.id;
});

/** Records a message attached to the change that names the issue, as `route_message` would. */
export const linkBoardIssue = command(linkBoardIssueSchema, async (input) => {
  requireFixtures();
  const scope = getRequestEvent().locals.scope;
  const changeId = parseId("change", input.changeId);
  if (!changeId.ok) error(400, "Bad change id");
  unwrap(
    await scope.resolve(RoutingLogToken).record({
      projectId: projectIdOf(input.projectId),
      messageId: `message-linked:${scope.resolve(IdGeneratorToken).next("event")}`,
      routing: { decision: "attach", changeId: changeId.value, issues: [input.issue] },
      reason: "attached by the fixture",
      evidence: ["fixture"],
    }),
  );
});

/** Seeds one chat (design D14); returns the project id and the ids by name. */
export const seedChat = command(seedChatSchema, async (input) => {
  const handles = requireFixtures();
  const seeded = await seedChatOn(chatSeedPorts(getRequestEvent().locals.scope, handles), input);
  return { projectId: seeded.projectId, ids: seeded.ids };
});

/** Changes a seeded forge item; with `load`, the stored copy follows. */
export const chatForgeItem = command(chatForgeItemSchema, async (input) => {
  const handles = requireFixtures();
  await changeForgeItemOn(forgeItemChangePorts(getRequestEvent().locals.scope, handles), {
    ...input,
    projectId: projectIdOf(input.projectId),
  });
});

/** Posts one more message, like a user or the orchestrator would; returns its id. */
export const chatPost = command(chatPostSchema, async ({ projectId, author, text, thread }) => {
  requireFixtures();
  const scope = getRequestEvent().locals.scope;
  const orchestrator = scope.resolve(OrchestratorToken);
  const shaping = thread === undefined ? undefined : parseId("shaping", thread);
  if (shaping?.ok === false) error(400, "Bad shaping id");
  const input = {
    ...(shaping === undefined ? {} : { thread: { kind: "shaping", id: shaping.value } as const }),
    projectId: projectIdOf(projectId),
    text,
    key: `chat:live:${scope.resolve(IdGeneratorToken).next("event")}`,
  };
  const posted =
    author === "user"
      ? await orchestrator.postUserMessage(input)
      : await orchestrator.postOrchestratorMessage(input);
  return unwrap(posted).id;
});

/** Opens a blocking question about a Shaping, citing the change; returns the request id. */
export const shapingOpenRequest = command(shapingOpenRequestSchema, async (input) => {
  requireFixtures();
  const shaping = parseId("shaping", input.shapingId);
  if (!shaping.ok) error(400, "Bad shaping id");
  const opened = await getRequestEvent()
    .locals.scope.resolve(RequestsToken)
    .open({
      projectId: projectIdOf(input.projectId),
      kind: "question",
      subject: { kind: "shaping", shapingId: shaping.value },
      origin: {},
      content: {
        ask: "Cap the burst too?",
        whyNow: "The brief names one cap",
        evidence: [{ kind: "change", id: input.changeId, version: 1 }],
        options: [
          { id: "a", label: "Yes", consequence: "The brief grows" },
          { id: "b", label: "No", consequence: "The brief stays" },
        ],
        ifNotAnswered: { blocking: true, onLater: "The Shaping waits" },
      },
      key: `fixture:shaping:${shaping.value}`,
    });
  return unwrap(opened).id;
});

/**
 * Asks where a user message goes, with `Just answer` and a new Shaping `Login limits` as choices;
 * returns the id of the question.
 */
export const chatAsk = command(chatAskSchema, async ({ projectId, messageId }) => {
  requireFixtures();
  const asked = await getRequestEvent()
    .locals.scope.resolve(OrchestratorToken)
    .askClarification(projectIdOf(projectId), {
      messageId,
      question: "Where should this go?",
      choices: [{ decision: "reply" }, { decision: "shape", title: "Login limits" }],
    });
  return unwrap(asked).id;
});

/** Records the routing of a user message, as the orchestrator's `route_message` would. */
export const chatRoute = command(chatRouteSchema, async (input) => {
  requireFixtures();
  const routed = await getRequestEvent()
    .locals.scope.resolve(RoutingLogToken)
    .record({
      projectId: projectIdOf(input.projectId),
      messageId: input.messageId,
      routing: { decision: input.decision },
      reason: "routed by the fixture",
      evidence: ["fixture"],
    });
  if (!routed.ok && routed.error.code !== "already-routed") throw new Error(routed.error.message);
});

/** Answers a waiting request with its first option. */
export const chatAnswerRequest = command(chatAnswerRequestSchema, async (input) => {
  requireFixtures();
  const scope = getRequestEvent().locals.scope;
  const requestId = parseId("request", input.requestId);
  if (!requestId.ok) error(400, "Bad request id");
  const view = unwrap(await scope.resolve(RequestsToken).get(requestId.value));
  const [option] = view.content.options;
  if (option === undefined) throw new Error("the request has no option");
  unwrap(
    await scope
      .resolve(UserAnswersToken)
      .answer(requestId.value, { optionId: option.id, contentVersion: view.contentVersion }),
  );
});

/** Opens a question about the named change (starting it first); returns the request id. */
export const chatOpenRequest = command(chatOpenRequestSchema, async (input) => {
  const handles = requireFixtures();
  const scope = getRequestEvent().locals.scope;
  const projectId = projectIdOf(input.projectId);
  const row = (await scope.resolve(ChangesToken).listChanges(projectId)).find(
    (c) => c.name === input.change,
  );
  if (row === undefined) throw new Error(`no change named ${input.change}`);
  const ports = chatSeedPorts(scope, handles);
  const opened = await openQuestion(ports, projectId, row.id, {
    ask: `Question about ${input.change}`,
    whyNow: "Opened by the fixture",
    key: `chat:open:${scope.resolve(IdGeneratorToken).next("request")}`,
  });
  return opened.id;
});

/** Merges the change (walking it through its phases), so a later redirect to it is refused. */
export const chatMergeChange = command(chatMergeChangeSchema, async (input) => {
  const handles = requireFixtures();
  const scope = getRequestEvent().locals.scope;
  const changeId = parseId("change", input.changeId);
  if (!changeId.ok) error(400, "Bad change id");
  const ports = chatSeedPorts(scope, handles);
  await mergeChange(
    { ports: ports.steps, projectId: projectIdOf(input.projectId), scenario: "chat" },
    changeId.value,
  );
});

/** Removes the project, as deleting it in its settings does (publishes `project.removed`). */
export const chatRemoveProject = command(chatRemoveProjectSchema, async ({ projectId }) => {
  requireFixtures();
  const removed = await getRequestEvent()
    .locals.scope.resolve(ProjectsToken)
    .remove(projectIdOf(projectId));
  if (!removed.ok) error(409, removed.error.message);
});

/**
 * Chat reads since the last reset (see `ChatCalls`): `listMessages`, `related`, `resolveMany`
 * (`ReferenceSearch.resolveMany` only), `versions` (values served to live streams, so it stops
 * growing once no stream is open), `forgeLists` (item listings and searches on the fixture forges)
 * and `forgeReads` (reads of items by number on them).
 */
export const chatCalls = command(async () => {
  const handles = requireFixtures();
  const { forgeLists, forgeReads } = handles.counters.snapshot();
  return { ...handles.chat.calls(), forgeLists, forgeReads };
});

export const boardCalls = command(async () => {
  return requireFixtures().board.current?.calls() ?? { reads: 0, versions: 0 };
});

const timelinePorts = () => timelineSeedPorts(getRequestEvent().locals.scope, requireFixtures());

/**
 * Seeds a timeline scenario whose sessions run on the scripted agent; returns the project id and
 * the ids by name. A second call needs `resetFixture` first.
 */
export const seedTimeline = command(seedTimelineSchema, async ({ scenario }) => {
  const seeded = await seedTimelineScenario(timelinePorts(), scenario);
  return { projectId: seeded.projectId, ids: seeded.ids };
});

/** Starts and ends turns of a seeded session and sends what its agent says and does. */
export const driveSession = command(driveSessionSchema, async (input) => {
  const sessionId = parseId("session", input.sessionId);
  if (!sessionId.ok) error(400, "Bad session id");
  await driveSessionOn(timelinePorts(), sessionId.value, input.updates);
});

/** Moves a change into its next phase, or through the rest of them and merges it. */
export const driveChange = command(driveChangeSchema, async (input) => {
  const changeId = parseId("change", input.changeId);
  if (!changeId.ok) error(400, "Bad change id");
  await driveChangeOn(timelinePorts(), changeId.value, input.to);
});

/** Records a progress note of a Shaping, as its agent would. */
export const driveShaping = command(driveShapingSchema, async (input) => {
  const shapingId = parseId("shaping", input.shapingId);
  if (!shapingId.ok) error(400, "Bad Shaping id");
  await driveShapingOn(timelinePorts(), shapingId.value, input.progress);
});

/** Timeline service calls since the last reset: `versions` of live version reads, `reads` of the rest. */
export const timelineCalls = command(async () => requireFixtures().timeline.calls());

/** Stores a failed `fixture.effect`, as three failed attempts would leave it. */
export const seedFailedEffect = command(
  object({ key: pipe(string(), minLength(1)), lastError: string() }),
  async (input) => {
    requireFixtures();
    const scope = getRequestEvent().locals.scope;
    await seedFailedEffectOn(scope.resolve(StoreToken), scope.resolve(ClockToken), input);
  },
);

export const settingsCalls = command(async () => fixtureHandles().settingsCounter.calls());

export const usageCalls = command(async () => fixtureHandles().counter.current?.calls() ?? 0);

export const resetFixture = command(async () => {
  const handles = fixtureHandles();
  handles.source.reset();
  handles.waiting.clear();
  handles.counter.current?.reset();
  const scope = getRequestEvent().locals.scope;
  const ports = usageSeedPorts(scope);
  const projects = await scope.resolve(ProjectsToken).list();
  await ports.clearUsage(projects.filter((p) => p.repo.owner === "acme").map((p) => p.id));
  await restoreFixturePricing(ports);
  if (!handles.active) return;
  await resetStoredFixture(scope, handles);
  handles.settingsCounter.reset();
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
  const search = getRequestEvent().locals.scope.resolve(RepositorySearchToken);
  await seedRepositoriesOn(requireFixtures(), search, input);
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
  const pools = getRequestEvent().locals.scope.resolve(ModelPoolsToken);
  await seedPoolModel(pools, models.registry.lookup(modelId) !== undefined, modelId);
});

/** Stores runtimes, worker models, providers and deciders for a journey. */
export const seedPools = command(seedPoolsSchema, async (input) => {
  const handles = requireFixtures();
  await seedPoolsOn(poolsSeedPorts(getRequestEvent().locals.scope, handles), input);
});

/** Scores one worker model as a decider would; for the technical checks. */
export const scorePoolModel = command(scorePoolModelSchema, async (input) => {
  requireFixtures();
  await scorePoolModelOn(getRequestEvent().locals.scope.resolve(ModelPoolsToken), input);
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
