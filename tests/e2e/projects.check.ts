import { beforeEach, test, type WebContext, type WebFixtures, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenLoaded } from "../../e2e/pending.ts";
import {
  fixtureCounters,
  seedAccounts,
  seedConnection,
  seedRepositories,
} from "./support/connections-seed.ts";
import {
  releaseClone,
  seedClone,
  seedEnvironment,
  seedOrchestratorModel,
  seedProjects,
} from "./support/projects-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { openSettled } from "./support/settled-page.ts";
import {
  finishedBodies,
  keepResourceTimings,
  remoteName,
  trackRemote,
  untilQuiet,
} from "./support/tracking.ts";

type Agent = WebContext["agent"];

const BOB = "github:github.com:bob";
const FULL = ["repo", "read:org"];
const MODEL = "anthropic/claude-opus-5";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

/** A connection with repositories and an orchestrator model: everything Add project needs. */
async function seedReady(screen: WebScreen): Promise<void> {
  await seedAccounts(screen, { github: ["bob"], gitea: [] });
  await seedConnection(screen, { ref: BOB, scopes: FULL });
  await seedRepositories(screen, {
    connection: BOB,
    repos: [
      { name: "acme/api" },
      { name: "acme/web" },
      { name: "bob/notes" },
      { name: "acme/site", push: false },
      { name: "acme/tracker", issues: false },
    ],
  });
  await seedOrchestratorModel(screen, MODEL);
}

const repositories = (screen: WebScreen) =>
  screen.getByRole("list", "Repositories").getByRole("listitem");

const progressOf = (screen: WebScreen) => screen.getByRole("region", "Clone progress");

const projectList = (screen: WebScreen) => screen.getByRole("list", "Projects", { exact: false });

/** Opens the Add project form and waits until its connections are listed. */
async function openAdd(screen: WebScreen): Promise<void> {
  await openSettled(screen, "/projects/new");
  await expect(screen.getByRole("option", BOB)).toBeAttached();
}

async function chooseConnection(screen: WebScreen, agent: Agent): Promise<void> {
  await agent.act("Choose {connection} in the Connection list", { params: { connection: BOB } });
  await expect(screen.getByLabel("Connection")).toHaveValue(BOB);
}

async function pickRepository(screen: WebScreen, agent: Agent, repository: string): Promise<void> {
  await agent.act("Select the {repository} repository in the Repositories list", {
    params: { repository },
  });
  await expect(screen.getByLabel(repository)).toBeChecked();
}

async function fillAdd(screen: WebScreen, agent: Agent, repository: string): Promise<void> {
  await openAdd(screen);
  await chooseConnection(screen, agent);
  await expect(screen.getByLabel(repository)).toBeVisible();
  await agent.act("Type {repository} in the Search repositories field", {
    params: { repository },
  });
  await expect(repositories(screen)).toHaveCount(1);
  await pickRepository(screen, agent, repository);
  await agent.act("Choose {model} in the Orchestrator model list", { params: { model: MODEL } });
  await expect(screen.getByLabel("Orchestrator model")).toHaveValue(MODEL);
}

const submit = (agent: Agent) => agent.act("Click the Add project button below the form");

async function listRender(launch: WebFixtures["launch"], setup: WebScreen, count: number) {
  await resetFixture(setup);
  await seedProjects(setup, count);
  const before = await fixtureCounters(setup);
  const session = await launch({ name: `projects-${count}` });
  try {
    const tracker = await trackRemote(session);
    await openSettled(session.screen, "/");
    await expect(session.screen.getByRole("link", "github.com/acme/bulk-1")).toBeVisible();
    await untilQuiet(() => tracker.count);
    const after = await fixtureCounters(setup);
    const counted = { requests: tracker.count, lists: after.projectLists - before.projectLists };
    await fixtureCounters(session.screen);
    await expect.poll(() => tracker.count).toBe(counted.requests + 1);
    return counted;
  } finally {
    await session.dispose();
  }
}

test("Project list requests stay constant", async ({ launch, screen }) => {
  const one = await listRender(launch, screen, 1);
  const twenty = await listRender(launch, screen, 20);
  expect(one.lists).toBe(1);
  expect(twenty).toEqual(one);
});

test("Projects are listed and open", async ({ agent, screen }) => {
  await seedProjects(screen, 2);
  await openSettled(screen, "/");
  const items = projectList(screen).getByRole("listitem");
  await expect(items).toHaveCount(2);
  const first = items.filter({ hasText: "github.com/acme/bulk-1" });
  await expect(first).toContainText("conn-1");
  await expect(first).toContainText("/home/u/ls_projects/acme/bulk-1");
  await expect(items.filter({ hasText: "github.com/acme/bulk-2" })).toHaveCount(1);
  await agent.act("Open the project github.com/acme/bulk-1 by clicking its link");
  await expect(screen.getByRole("heading", "acme/bulk-1")).toBeVisible();
});

test("Fresh install shows the first-run steps", async ({ screen }) => {
  await openSettled(screen, "/");
  const steps = screen.getByRole("list", "First run steps");
  await expect(steps.getByRole("listitem", "Step Environment")).toContainText("ok");
  const connections = steps.getByRole("listitem", "Step Connections");
  await expect(connections).toContainText("no connection");
  await expect(connections.getByRole("link", "Connect an account")).toHaveAttribute(
    "href",
    "/connections",
  );
  await expect(steps.getByRole("button", "Add project")).toBeDisabled();
});

test("Ready to add enables Add project", async ({ screen }) => {
  await seedAccounts(screen, { github: ["bob"], gitea: [] });
  await seedConnection(screen, { ref: BOB, scopes: FULL });
  await openSettled(screen, "/");
  const steps = screen.getByRole("list", "First run steps");
  await expect(steps.getByRole("listitem", "Step Connections")).toContainText("ok");
  await expect(steps.getByRole("link", "Add project")).toBeVisible();
});

test("Missing git shows its fix command and keeps Add project disabled", async ({ screen }) => {
  await seedEnvironment(screen, null);
  await openSettled(screen, "/");
  const step = screen.getByRole("listitem", "Step Environment");
  await expect(step.getByText("git is missing.", { exact: false })).toBeVisible();
  await expect(screen.locator("code", { within: step })).toHaveText(
    /brew install git|sudo apt-get install git/,
  );
  await expect(screen.getByRole("button", "Add project")).toBeDisabled();
});

test("Old git offers an upgrade", async ({ screen }) => {
  await seedEnvironment(screen, "git version 2.25.1");
  await openSettled(screen, "/");
  await expect(screen.getByText("git 2.25.1 is too old", { exact: false })).toBeVisible();
});

test("Connections follow changes live on the first run", async ({ screen }) => {
  await openSettled(screen, "/");
  const step = screen.getByRole("listitem", "Step Connections");
  await expect(step).toContainText("no connection");
  await seedAccounts(screen, { github: ["bob"], gitea: [] });
  await seedConnection(screen, { ref: BOB, scopes: FULL });
  await expect(step).toContainText("ok");
});

test("Header links to Add project and Connections", async ({ screen }) => {
  await openSettled(screen, "/");
  const nav = screen.getByRole("navigation", "Main");
  await expect(nav.getByRole("link", "Add project")).toHaveAttribute("href", "/projects/new");
  await expect(nav.getByRole("link", "Connections")).toHaveAttribute("href", "/connections");
});

test("New is not a project id", async ({ screen }) => {
  await openSettled(screen, "/projects/new");
  await expect(screen.getByRole("heading", "Add project")).toBeVisible();
  const notFound = screen.getByText("Project not found", { exact: false });
  await expect(notFound).toHaveCount(0);
  // The same query finds the text on a project that does not exist.
  await openSettled(screen, "/projects/prj-unknown");
  await expect(notFound).toBeVisible();
});

test("Search narrows the list", async ({ agent, screen }) => {
  await seedReady(screen);
  await openAdd(screen);
  await chooseConnection(screen, agent);
  await expect(repositories(screen)).toHaveCount(5);
  await agent.act("Type {text} in the Search repositories field", { params: { text: "ACME/a" } });
  await expect(repositories(screen)).toHaveCount(1);
  await expect(screen.getByRole("list", "Repositories")).toContainText("acme/api");
});

test("Refresh lists again", async ({ agent, screen }) => {
  await seedReady(screen);
  await openAdd(screen);
  await chooseConnection(screen, agent);
  await expect(screen.getByLabel("acme/api")).toBeVisible();
  // The seed drops the server cache, but the page still shows the old results until Refresh.
  await seedRepositories(screen, { connection: BOB, repos: [{ name: "acme/new" }] });
  await expect(screen.getByLabel("acme/new")).toHaveCount(0);
  await agent.act("Click the Refresh button");
  await expect(screen.getByLabel("acme/new")).toBeVisible();
});

test("Read-only repository cannot be picked", async ({ agent, screen }) => {
  await seedReady(screen);
  await openAdd(screen);
  await chooseConnection(screen, agent);
  await expect(screen.getByRole("radio", /^acme\/site/)).toBeDisabled();
  await expect(screen.getByText("Missing push access", { exact: false })).toBeVisible();
  await expect(screen.getByRole("radio", /^acme\/tracker/)).toBeDisabled();
  await expect(screen.getByText("Missing issue access", { exact: false })).toBeVisible();
});

test("Empty orchestrator pool", async ({ agent, screen }) => {
  await seedAccounts(screen, { github: ["bob"], gitea: [] });
  await seedConnection(screen, { ref: BOB, scopes: FULL });
  await seedRepositories(screen, { connection: BOB, repos: [{ name: "acme/api" }] });
  await openAdd(screen);
  await expect(screen.getByText("No orchestrator model exists", { exact: false })).toBeVisible();
  await expect(screen.getByRole("link", /Settings → Pools/)).toHaveAttribute(
    "href",
    "/settings/pools",
  );
  await chooseConnection(screen, agent);
  await expect(screen.getByLabel("acme/api")).toBeVisible();
  await pickRepository(screen, agent, "acme/api");
  await submit(agent);
  await expect(screen.getByText("Choose an orchestrator model.", { exact: false })).toBeVisible();
});

test("Project is added and cloned", async ({ agent, screen }) => {
  await seedReady(screen);
  await seedClone(screen, "pause-at:40");
  await fillAdd(screen, agent, "acme/api");
  await submit(agent);
  await expect(screen).toHaveURL(/\/projects\/new\/.+/);
  const progress = progressOf(screen);
  await expect(progress).toContainText("receiving");
  await expect(progress).toContainText("40%");
  await releaseClone(screen);
  await expect(progress.getByText("Project ready", { exact: false })).toBeVisible();
  await expect(progress.getByRole("link", "Open project")).toHaveAttribute(
    "href",
    /\/projects\/.+/,
  );
  await expect(progress.getByRole("button", "Initialise specs")).toBeDisabled();
  await expect(
    progress.getByText("Available once spec init ships", { exact: false }),
  ).toBeVisible();
  await openSettled(screen, "/");
  const item = screen.getByRole("listitem").filter({ hasText: "github.com/acme/api" });
  await expect(item).toContainText("/home/u/ls_projects/acme/api");
});

test("Reload during a clone", async ({ agent, screen }) => {
  await seedReady(screen);
  await seedClone(screen, "pause-at:60");
  await fillAdd(screen, agent, "acme/api");
  await submit(agent);
  const progress = progressOf(screen);
  await expect(progress).toContainText("60%");
  await screen.reload();
  await whenLoaded(screen);
  await expect(progress).toContainText("receiving");
  await expect(progress).toContainText("60%");
  const noJob = progress.getByText("No clone in progress", { exact: false });
  await expect(noJob).toHaveCount(0);
  // The same query finds the text where no job runs.
  await openSettled(screen, "/projects/new/prj-unknown");
  await expect(noJob).toBeVisible();
});

test("Cancel a running clone", async ({ agent, screen }) => {
  await seedReady(screen);
  await seedClone(screen, "pause-at:30");
  await fillAdd(screen, agent, "acme/api");
  await submit(agent);
  const progress = progressOf(screen);
  await expect(progress).toContainText("30%");
  await agent.act("Click the Cancel button");
  await expect(progress.getByText("Clone cancelled", { exact: false })).toBeVisible();
  await expect(progress.getByRole("link", "Back to Add project")).toBeVisible();
  await openSettled(screen, "/");
  await expect(screen.getByRole("list", "First run steps")).toBeVisible();
  await expect(projectList(screen)).toHaveCount(0);
  // The same query finds the list once a project exists.
  await seedProjects(screen, 1);
  await openSettled(screen, "/");
  await expect(projectList(screen)).toHaveCount(1);
});

test("Wrong token fails the clone and allows a retry", async ({ agent, screen }) => {
  await seedReady(screen);
  await seedClone(screen, "fail:unauthorized");
  await fillAdd(screen, agent, "acme/api");
  await submit(agent);
  const progress = progressOf(screen);
  await expect(progress.getByText("Clone failed: unauthorized", { exact: false })).toBeVisible();
  await expect(progress.getByRole("link", "Back to Add project")).toHaveAttribute(
    "href",
    "/projects/new",
  );
  await openSettled(screen, "/");
  await expect(screen.getByRole("list", "First run steps")).toBeVisible();
  await expect(projectList(screen)).toHaveCount(0);

  await seedClone(screen, "succeed");
  await fillAdd(screen, agent, "acme/api");
  await agent.act(
    "Click the Add project button below the form. The token works now, so this clone is expected to succeed",
  );
  await expect(progressOf(screen).getByText("Project ready", { exact: false })).toBeVisible();
  // The same list query finds the project the retry added.
  await openSettled(screen, "/");
  await expect(projectList(screen)).toHaveCount(1);
});

test("Repository already added", async ({ agent, screen }) => {
  await seedReady(screen);
  await fillAdd(screen, agent, "acme/api");
  await submit(agent);
  await expect(screen.getByText("Project ready", { exact: false })).toBeVisible();
  await fillAdd(screen, agent, "acme/api");
  await agent.act(
    "Click the Add project button below the form once. The repository was added before, so the form is expected to refuse it",
  );
  await expect(screen.getByText(/already exists/)).toBeVisible();
  await expect(screen).toHaveURL(/\/projects\/new$/);
});

test("Existing clone is reused", async ({ agent, screen }) => {
  await seedReady(screen);
  await seedClone(screen, "existing");
  await fillAdd(screen, agent, "acme/api");
  await submit(agent);
  await expect(screen.getByText("Project ready", { exact: false })).toBeVisible();
});

test("No-job page", async ({ screen }) => {
  await openSettled(screen, "/projects/new/prj-unknown");
  await expect(screen.getByText("No clone in progress", { exact: false })).toBeVisible();
  await expect(screen.getByRole("link", "Back to projects")).toHaveAttribute("href", "/");
});

test("No response or stream body contains the token", async ({ launch, screen }) => {
  await seedReady(screen);
  // A session of its own: nothing is in flight when its tracker starts.
  const session = await launch({ name: "watched" });
  await keepResourceTimings(session);
  const tracker = await session.trackRequests(/\/_app\/remote\//);
  await fillAdd(session.screen, session.agent, "acme/api");
  await submit(session.agent);
  await expect(session.screen.getByText("Project ready", { exact: false })).toBeVisible();
  await untilQuiet(() => tracker.count);
  const { bodies, skipped, pending, failed } = await finishedBodies(session.screen, tracker);
  expect(bodies.length).toBeGreaterThan(3);
  expect(skipped.map(remoteName)).toEqual(["connectionsVersion", "cloneProgress"]);
  expect(pending).toEqual([]);
  expect(failed).toEqual([]);
  for (const body of bodies) expect(body).not.toContain("tok-");
});
