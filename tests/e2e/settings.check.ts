import { beforeEach, test, type WebContext, type WebFixtures, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import * as v from "valibot";
import { openPage, whenLoaded } from "../../e2e/pending.ts";
import { openLoaded, remoteRequestsOf } from "./support/loaded-screen.ts";
import { navigateInApp } from "./support/navigate-in-app.ts";
import { seed } from "./support/remote-bridge.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { seedSettings } from "./support/settings-seed.ts";
import { keptRequests, remoteName, untilQuiet } from "./support/tracking.ts";

const CONFLICT = "Settings changed since they were loaded. Reload and try again.";
const FIXTURE_DSN_KEY = "fixture-key";
const SAVED = "Saved. Restart livespec to apply.";
const HELD_REFUSAL = "The project cannot be deleted while work is in progress: change Rate limit";
const HELD_REASON = "The project cannot be deleted while work is in progress.";
const SAVE_TOTAL =
  "Set the Total sessions field to {total} and click the Save button of the App settings form";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

test("Unknown project settings", async ({ request, screen }) => {
  const response = await request.get("/projects/prj-does-not-exist/settings");
  expect(response.status).toBe(404);
  await screen.navigate("/projects/prj-does-not-exist/settings");
  await expect(screen.getByText("Project not found", { exact: false })).toBeVisible();
});

test("The DSN never reaches the browser", async ({ launch, screen }) => {
  await seedSettings(screen, { variant: "dsn-stored" });
  // A session of its own: the tracker sees every document and response of the page from the start.
  const session = await launch({ name: "watched" });
  const page = session.screen;
  const tracker = await session.trackRequests(/^https?:\/\/[^/]+\/(_app\/remote\/|settings(\?|$))/);

  await openPage(page, "/settings");
  const config = page.locator("form").filter({ has: page.getByLabel("Telemetry DSN") });
  await expect(config.getByText("Set", { exact: true })).toBeVisible();
  await session.agent.act(
    "Set the Environment field to {environment} and click the Save button of the Configuration form",
    { params: { environment: "dsn-check" } },
  );
  await expect(page.getByText(SAVED)).toBeVisible();
  await untilQuiet(() => tracker.count);
  await page.reload();
  await whenLoaded(page);
  await expect(config.getByText("Set", { exact: true })).toBeVisible();
  await untilQuiet(() => tracker.count);

  const own = keptRequests(tracker);
  const answered = own.flatMap((r) =>
    r.response === undefined || r.response.headers["content-type"]?.includes("event-stream")
      ? []
      : [r.response],
  );
  const bodies: string[] = [];
  const unreadable: string[] = [];
  await Promise.all(
    answered.map((response) =>
      response.text().then(
        (text) => void bodies.push(text),
        (cause: unknown) => void unreadable.push(`${response.url}: ${String(cause)}`),
      ),
    ),
  );
  expect(own.filter((r) => r.resourceType === "document")).toHaveLength(2);
  expect(own.filter((r) => r.state !== "responded")).toEqual([]);
  expect(unreadable).toEqual([]);
  expect(bodies).toHaveLength(answered.length);
  expect(bodies.length).toBeGreaterThan(2);
  for (const body of bodies) expect(body).not.toContain(FIXTURE_DSN_KEY);
  await expect(config.getByLabel("Telemetry DSN")).toHaveValue("");
});

/** A session of its own on the App tab, so two of them share no storage. */
async function openTab(launch: WebFixtures["launch"], name: string) {
  const session = await launch({ name });
  await openPage(session.screen, "/settings");
  await expect(total(session.screen)).toBeVisible();
  return session;
}

const total = (screen: WebScreen) => screen.getByLabel("Total sessions");

test("Change from another tab shows live", async ({ launch }) => {
  const a = await openTab(launch, "a");
  const b = await openTab(launch, "b");
  expect(await total(b.screen).inputValue()).not.toBe("10");
  await a.agent.act(SAVE_TOTAL, { params: { total: "10" } });
  await expect(total(a.screen)).toHaveValue("10");
  await expect(total(b.screen)).toHaveValue("10");
});

test("Stale app settings save is refused", async ({ launch }) => {
  const a = await openTab(launch, "a");
  const b = await openTab(launch, "b");
  await a.agent.act(SAVE_TOTAL, { params: { total: "10" } });
  await expect(total(a.screen)).toHaveValue("10");
  // B learns of the change live, yet its form still holds the version it was loaded at.
  await expect(total(b.screen)).toHaveValue("10");

  await b.agent.act(SAVE_TOTAL, { params: { total: "11" } });
  await expect(b.screen.getByText(CONFLICT)).toBeVisible();

  await b.screen.reload();
  await whenLoaded(b.screen);
  await expect(total(b.screen)).toHaveValue("10");
});

test("An http MCP server is added and listed with transport http", async ({ agent, screen }) => {
  await seedSettings(screen);
  await openPage(screen, "/settings/mcp");
  await expect(screen.getByText("Add a server", { exact: true })).toBeVisible();
  await agent.act("Click Add a server to open the form");
  const form = screen.getByRole("form", "Add a server");
  const command = form.getByLabel("Command", { exact: false });
  await expect(command).toBeVisible();
  await agent.act(
    "In the Add a server form, type {name} into Name and choose {transport} in the Transport list",
    { params: { name: "remote", transport: "http" } },
  );
  await expect(form.getByLabel("URL")).toBeVisible();
  await expect(command).toHaveCount(0);
  await agent.act(
    "In the Add a server form, type {url} into URL, {headers} into Headers and {variables} into Variables, then click Add server",
    {
      params: {
        url: "https://mcp.example.com/mcp",
        headers: "Authorization: Bearer ${T}",
        variables: "T",
      },
    },
  );
  const row = screen.getByRole("listitem", "remote");
  await expect(row).toBeVisible();
  await expect(
    screen.locator("div > span", { within: row }).filter({ hasText: /^http$/ }),
  ).toBeVisible();
});

test("Delete confirmation keeps keyboard focus", async ({ agent, screen }) => {
  const seeded = await seedSettings(screen);
  await openPage(screen, `/projects/${seeded.projectId}/settings`);
  await expect(screen.getByRole("button", "Delete project")).toBeVisible();
  await agent.act("Click the Delete project button");
  await expect(screen.getByRole("button", "Confirm delete")).toBeFocused();
  await agent.act("Click the Cancel button");
  await expect(screen.getByRole("button", "Delete project")).toBeFocused();
});

test("Disabled delete button is described", async ({ screen }) => {
  const seeded = await seedSettings(screen);
  await openPage(screen, `/projects/${seeded.heldProjectId}/settings`);
  const button = screen.getByRole("button", "Delete project");
  await expect(button).toHaveAttribute("aria-describedby", /\S/);
  const reason = await button.getAttribute("aria-describedby");
  await expect(screen.locator(`[id="${reason}"]`)).toHaveText(HELD_REASON);
});

test("List refreshed in the same request", async ({ agent, context, screen }) => {
  const seeded = await seedSettings(screen);
  const tracker = await context.trackRequests(/\/_app\/remote\/[^/]+\/getProjects/, {
    captureBodies: false,
  });
  await openPage(screen, `/projects/${seeded.projectId}/settings`);
  await expect(screen.getByRole("button", "Delete project")).toBeVisible();
  const before = await untilQuiet(() => tracker.count);

  await agent.act("Click the Delete project button");
  await expect(screen.getByRole("button", "Confirm delete")).toBeVisible();
  await agent.act("Click the Confirm delete button");
  await expect(screen).toHaveURL(/\/$/);
  await expect(screen.getByText("github.com/acme/settings-held", { exact: false })).toBeVisible();
  await expect(screen.getByText("github.com/acme/settings-a", { exact: false })).toHaveCount(0);
  await untilQuiet(() => tracker.count);
  expect(tracker.count).toBe(before);
});

test("Server refuses a held project", async ({ agent, screen }) => {
  const seeded = await seedSettings(screen);
  await openPage(screen, `/projects/${seeded.heldProjectId}/settings`);
  await expect(screen.getByRole("button", "Delete project")).toBeDisabled();
  // The UI guard is only a hint: bypass it so the server is the one refusing.
  await screen.evaluate((selector: string) => {
    const button = document.querySelector(selector);
    if (button === null) throw new Error(`no element matches ${selector}`);
    button.removeAttribute("disabled");
    return null;
  }, "button[aria-describedby]");
  await expect(screen.getByRole("button", "Delete project")).toBeEnabled();
  await agent.act("Click the Delete project button");
  const prompt = screen.getByRole("alert").filter({ hasText: "The clone folder" });
  await expect(prompt).toBeVisible();
  const confirm = screen.getByRole("button", "Confirm delete", { exact: false });
  await expect(confirm).toBeVisible();
  await agent.act("Click the Confirm delete button");
  await expect(screen.getByText(HELD_REFUSAL)).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await expect(prompt).toHaveCount(0);
  // The trigger is disabled again, so focus lands on the reason instead of falling to the body.
  await expect(screen.getByText(HELD_REASON, { exact: true })).toBeFocused();
  await openPage(screen, "/");
  await expect(screen.getByText("github.com/acme/settings-held", { exact: false })).toBeVisible();
});

test("Already deleted project", async ({ agent, context, launch, screen }) => {
  const seeded = await seedSettings(screen);
  const path = `/projects/${seeded.projectId}/settings`;
  await openLoaded(context, screen, path, ["waitingForYou"]);
  await whenLoaded(screen);
  await expect(screen.getByRole("button", "Delete project")).toBeVisible();

  const other = await launch({ name: "other" });
  await openPage(other.screen, path);
  await expect(other.screen.getByRole("button", "Delete project")).toBeVisible();
  await other.agent.act("Click the Delete project button");
  await expect(other.screen.getByRole("button", "Confirm delete")).toBeVisible();
  await other.agent.act("Click the Confirm delete button");
  await expect(other.screen).toHaveURL(/\/$/);

  const tracker = await context.trackRequests(/./, { captureBodies: false });
  await agent.act("Click the Delete project button");
  await expect(screen.getByRole("button", "Confirm delete")).toBeVisible();
  await agent.act("Click the Confirm delete button");
  await expect(screen).toHaveURL(/\/$/);
  await expect(screen.getByText("github.com/acme/settings-held", { exact: false })).toBeVisible();
  await expect(screen.getByText("github.com/acme/settings-a", { exact: false })).toHaveCount(0);
  await untilQuiet(() => tracker.count);
  const requests = keptRequests(tracker);
  expect(requests.filter((r) => r.response !== undefined).length).toBeGreaterThan(0);
  // The list comes with the form response, as on a successful delete.
  expect(requests.filter((r) => remoteName(r.url) === "getProjects")).toEqual([]);
  expect(requests.flatMap((r) => r.response?.status ?? []).filter((s) => s >= 500)).toEqual([]);
});

interface PageFixtures {
  agent: WebContext["agent"];
  context: WebContext;
  screen: WebScreen;
}

const SAVE_MODE = "Choose {mode} in the Mode list of the Models section and click its Save button";
const SAVE_FRONTIER = "Check Allow frontier models and click the Save button of the Models section";

/**
 * Saves a mode, then only the frontier switch, on the project settings page shown on `screen`. The
 * values are read after each save has finished: its button is enabled again once the form was reset.
 */
async function saveModeThenFrontier({ agent, context, screen }: PageFixtures, projectId: string) {
  const section = screen.getByRole("region", "Models");
  const mode = section.getByLabel("Mode");
  const frontier = section.getByLabel("Allow frontier models");
  const save = section.getByRole("button", "Save");
  const finished = () => expect(save).toBeEnabled();
  await expect(mode).toHaveValue("standard");

  const first = await remoteRequestsOf(
    context,
    () => agent.act(SAVE_MODE, { params: { mode: "premium" } }),
    finished,
  );
  expect(first).toEqual(["saveProjectModels"]);
  await expect(mode).toHaveValue("premium");

  const second = await remoteRequestsOf(context, () => agent.act(SAVE_FRONTIER), finished);
  expect(second).toEqual(["saveProjectModels"]);
  await openPage(screen, `/projects/${projectId}/settings`);
  await expect(mode).toHaveValue("premium");
  await expect(frontier).toBeChecked();
}

test("A saved mode stays in the form after a direct load", async ({ agent, context, screen }) => {
  const seeded = await seedSettings(screen);
  await openPage(screen, `/projects/${seeded.projectId}/settings`);
  await saveModeThenFrontier({ agent, context, screen }, seeded.projectId);
});

test("A saved mode stays in the form after a client-side navigation", async ({
  agent,
  context,
  screen,
}) => {
  const seeded = await seedSettings(screen);
  await openPage(screen, `/projects/${seeded.projectId}`);
  await expect(screen.getByRole("link", "Settings")).toBeVisible();
  await agent.act("Click the Settings link in the project header");
  await expect(screen).toHaveURL(`/projects/${seeded.projectId}/settings`);
  await saveModeThenFrontier({ agent, context, screen }, seeded.projectId);
});

test("Stale project models are refused", async ({ agent, launch, screen }) => {
  const seeded = await seedSettings(screen);
  const path = `/projects/${seeded.projectId}/settings`;
  const { mode, frontier, save } = modelsSection(screen);
  await openPage(screen, path);
  await expect(mode).toHaveValue("standard");

  const other = await launch({ name: "other" });
  const theirs = modelsSection(other.screen);
  await openPage(other.screen, path);
  await expect(theirs.mode).toHaveValue("standard");
  await other.agent.act(SAVE_MODE, { params: { mode: "premium" } });
  await expect(theirs.mode).toHaveValue("premium");
  await expect(theirs.save).toBeEnabled();
  await other.agent.act(SAVE_FRONTIER);
  await expect(theirs.frontier).toBeChecked();
  await expect(theirs.save).toBeEnabled();

  // The page follows no live update of project settings, so its form still holds the old version.
  await agent.act(SAVE_MODE, { params: { mode: "budget" } });
  await expect(screen.getByRole("region", "Models").getByText(CONFLICT)).toBeVisible();
  await expect(save).toBeEnabled();

  await screen.reload();
  await whenLoaded(screen);
  await expect(mode).toHaveValue("premium");
  await expect(frontier).toBeChecked();
});

test("Models and pack save after the writable folders", async ({ agent, screen }) => {
  const seeded = await seedSettings(screen);
  const path = `/projects/${seeded.projectId}/settings`;
  const { mode, save } = modelsSection(screen);
  const section = screen.getByRole("region", "Writable folders");
  const folders = section.getByLabel("Folders, one per line");
  const button = section.getByRole("button", "Save folders");
  await openPage(screen, path);
  await expect(folders).toHaveValue("");
  await agent.act("In the Writable folders section enter {folder} and click Save folders", {
    params: { folder: "gen" },
  });
  await expect(folders).toHaveValue("gen");
  await expect(button).toBeEnabled();
  await agent.act(SAVE_MODE, { params: { mode: "premium" } });
  await expect(mode).toHaveValue("premium");
  await expect(save).toBeEnabled();
  await agent.act("Choose fixture-pack in the Workflow pack section and click Switch pack");
  await expect(screen.getByRole("button", "Switch pack")).toBeEnabled();
  await expect(screen.getByText(CONFLICT)).toHaveCount(0);

  await openPage(screen, path);
  await expect(folders).toHaveValue("gen");
  await expect(mode).toHaveValue("premium");
  await expect(screen.getByRole("radio", "fixture-pack", { exact: false })).toBeChecked();
});

/**
 * Saves only the total sessions on the App page shown on `screen`: the stored retention of 30 days,
 * which is not the first option, has to stay selected.
 */
async function saveTotalKeepsRetention({ agent, context, screen }: PageFixtures) {
  const retention = screen.getByLabel("Outbox retention");
  await expect(retention).toHaveValue("30");
  const saved = context.waitForResponse((r) => remoteName(r.url) === "saveAppSettings");
  const requests = await remoteRequestsOf(
    context,
    () => agent.act(SAVE_TOTAL, { params: { total: "10" } }),
    async () => void (await saved),
  );
  expect(requests).toContain("saveAppSettings");
  await expect(total(screen)).toHaveValue("10");
  await expect(retention).toHaveValue("30");
}

test("A save keeps the retention after a direct load", async ({ agent, context, screen }) => {
  await openPage(screen, "/settings");
  await saveTotalKeepsRetention({ agent, context, screen });
});

test("A save keeps the retention after a client-side navigation", async ({
  agent,
  context,
  screen,
}) => {
  await openPage(screen, "/");
  await expect(screen.getByRole("link", "Settings")).toBeVisible();
  await agent.act("Click the Settings link");
  await expect(screen).toHaveURL("/settings");
  await saveTotalKeepsRetention({ agent, context, screen });
});

test("A failed settings page does not stay on the next page", async ({
  agent,
  context,
  screen,
}) => {
  await context.route(/\/_app\/remote\/[^/]+\/getMcpLibrary(?![A-Za-z])/, (route) => route.abort());
  await openPage(screen, "/settings");
  const sections = screen.getByRole("navigation", "Settings sections");
  await expect(sections.getByRole("link", "MCP servers")).toBeVisible();
  await agent.act("Click MCP servers in the settings navigation");
  await expect(screen.getByRole("alert")).toHaveText("Settings could not be loaded.");

  await agent.act("Click Skills in the settings navigation");
  await expect(screen).toHaveURL("/settings/skills");
  await expect(screen.getByRole("heading", "Sources")).toBeVisible();
  await expect(screen.getByText("Settings could not be loaded.")).toHaveCount(0);
});

/** The Configuration form of the App page, and a wait for one of its saves to finish. */
function configForm({ agent, context, screen }: PageFixtures) {
  const form = screen.locator("form").filter({ has: screen.getByLabel("Telemetry DSN") });
  const save = async (instruction: string, params: Record<string, string>) => {
    const requests = await remoteRequestsOf(
      context,
      () => agent.act(instruction, { params }),
      () => expect(form.getByRole("button", "Save")).toBeEnabled(),
    );
    expect(requests).toContain("saveAppConfig");
  };
  return { form, save };
}

const SAVE_ENVIRONMENT =
  "Set the Environment field to {environment} and click the Save button of the Configuration form";

test("A saved log level stays in the config form", async ({ agent, context, screen }) => {
  await openPage(screen, "/settings");
  const { form, save } = configForm({ agent, context, screen });
  const level = form.getByLabel("Log level");
  await expect(level).toHaveValue("info");

  await save("Choose {level} in the Log level list and click the Save button of its form", {
    level: "warn",
  });
  await expect(level).toHaveValue("warn");

  await save(SAVE_ENVIRONMENT, { environment: "level-check" });
  await openPage(screen, "/settings");
  await expect(form.getByLabel("Environment")).toHaveValue("level-check");
  await expect(level).toHaveValue("warn");
});

test("A saved log switch stays in the config form", async ({ agent, context, screen }) => {
  await openPage(screen, "/settings");
  const { form, save } = configForm({ agent, context, screen });
  const logs = form.getByLabel("Send logs");
  await expect(logs).toHaveValue("true");

  await save("Choose {logs} in the Send logs list and click the Save button of its form", {
    logs: "false",
  });
  await expect(logs).toHaveValue("false");

  await save(SAVE_ENVIRONMENT, { environment: "logs-check" });
  await openPage(screen, "/settings");
  await expect(form.getByLabel("Environment")).toHaveValue("logs-check");
  await expect(logs).toHaveValue("false");
});

test("A saved http MCP server keeps its transport in the edit form", async ({
  agent,
  context,
  screen,
}) => {
  await seedSettings(screen);
  await openPage(screen, "/settings/mcp");
  await expect(screen.getByText("Add a server", { exact: true })).toBeVisible();
  await agent.act("Click Add a server to open the form");
  const add = screen.getByRole("form", "Add a server");
  await expect(add.getByLabel("Command", { exact: false })).toBeVisible();
  await agent.act(
    "In the Add a server form, type {name} into Name and choose {transport} in the Transport list",
    { params: { name: "kept", transport: "http" } },
  );
  await expect(add.getByLabel("URL")).toBeVisible();
  await agent.act("In the Add a server form, type {url} into URL, then click Add server", {
    params: { url: "https://mcp.example.com/mcp" },
  });
  await expect(screen.getByRole("listitem", "kept")).toBeVisible();

  await agent.act("Click Edit kept to open its form");
  const edit = screen.getByRole("form", "Edit kept");
  const transport = edit.getByLabel("Transport");
  await expect(transport).toHaveValue("http");
  const requests = await remoteRequestsOf(
    context,
    () =>
      agent.act("In the Edit kept form, type {variables} into Variables, then click Save", {
        params: { variables: "KEPT_TOKEN" },
      }),
    () => expect(edit.getByText("Saved kept.")).toBeVisible(),
  );
  expect(requests).toContain("saveMcpServer");
  await expect(screen.getByRole("listitem", "kept")).toContainText("KEPT_TOKEN");
  await expect(transport).toHaveValue("http");
  await expect(edit.getByLabel("URL")).toHaveValue("https://mcp.example.com/mcp");
});

/** The Models section of the project settings page shown on `screen`. */
function modelsSection(screen: WebScreen) {
  const section = screen.getByRole("region", "Models");
  return {
    mode: section.getByLabel("Mode"),
    frontier: section.getByLabel("Allow frontier models"),
    save: section.getByRole("button", "Save"),
  };
}

const PLAIN_REPO = "github.com/acme/settings-a";
const HELD_REPO = "github.com/acme/settings-held";
const DEMO_REPO = "github.com/acme/demo";

/** Opens the settings of `repo` from the project list shown on `screen`, by its links. */
async function openSettingsOf(
  { agent, screen }: Pick<PageFixtures, "agent" | "screen">,
  repo: string,
  path: string,
): Promise<void> {
  await agent.act("Click the project {repo} in the project list", { params: { repo } });
  await expect(screen.getByRole("link", "Settings")).toBeVisible();
  await agent.act("Click the Settings link in the project header");
  await expect(screen).toHaveURL(path);
  await whenLoaded(screen);
}

/** Returns from a project's settings to the project list, by the browser history. */
async function backToProjects({ agent, screen }: Pick<PageFixtures, "agent" | "screen">) {
  await agent.act("Go back in the browser history");
  await expect(screen).toHaveURL(/\/projects\/[^/]+$/);
  await agent.act("Go back in the browser history");
  await expect(screen.getByRole("list", "Projects")).toBeVisible();
}

test("Model settings of one project stay out of another", async ({ agent, context, screen }) => {
  const seeded = await seedSettings(screen);
  const first = `/projects/${seeded.projectId}/settings`;
  const second = `/projects/${seeded.heldProjectId}/settings`;
  const { mode, frontier, save } = modelsSection(screen);
  await openPage(screen, "/");
  await openSettingsOf({ agent, screen }, PLAIN_REPO, first);
  await expect(mode).toHaveValue("standard");
  await agent.act(SAVE_MODE, { params: { mode: "premium" } });
  await expect(mode).toHaveValue("premium");
  await expect(save).toBeEnabled();
  await agent.act(SAVE_FRONTIER);
  await expect(frontier).toBeChecked();
  await expect(save).toBeEnabled();

  await backToProjects({ agent, screen });
  await openSettingsOf({ agent, screen }, HELD_REPO, second);
  await expect(mode).toHaveValue("standard");
  await expect(frontier).not.toBeChecked();
  const requests = await remoteRequestsOf(
    context,
    () => agent.act(SAVE_FRONTIER),
    () => expect(save).toBeEnabled(),
  );
  expect(requests).toContain("saveProjectModels");
  await openPage(screen, "/");
  await openSettingsOf({ agent, screen }, HELD_REPO, second);
  await expect(mode).toHaveValue("standard");
  await expect(frontier).toBeChecked();

  await agent.act("Choose {mode} in the Mode list of the Models section", {
    params: { mode: "budget" },
  });
  await expect(mode).toHaveValue("budget");
  await backToProjects({ agent, screen });
  await openSettingsOf({ agent, screen }, PLAIN_REPO, first);
  await expect(mode).toHaveValue("premium");
  await expect(frontier).toBeChecked();
});

/** A third seeded project: unlike the held one, it may switch its pack and be deleted. */
async function otherSettingsPath(screen: WebScreen): Promise<string> {
  const id = v.parse(v.string(), await seed(screen, "seedProject", { repo: "demo" }));
  return `/projects/${id}/settings`;
}

test("The pack choice of one project stays out of another", async ({ agent, screen }) => {
  const seeded = await seedSettings(screen);
  const second = await otherSettingsPath(screen);
  const section = screen.getByRole("region", "Workflow pack");
  const builtin = section.getByRole("radio", "agent-skills", { exact: false });
  const other = section.getByRole("radio", "fixture-pack", { exact: false });
  const button = section.getByRole("button", "Switch pack");
  await openPage(screen, "/");
  await openSettingsOf({ agent, screen }, PLAIN_REPO, `/projects/${seeded.projectId}/settings`);
  await expect(builtin).toBeChecked();
  await agent.act("Choose fixture-pack in the Workflow pack section and click Switch pack");
  await expect(button).toBeEnabled();
  await expect(other).toBeChecked();

  await backToProjects({ agent, screen });
  await openSettingsOf({ agent, screen }, DEMO_REPO, second);
  await expect(builtin).toBeChecked();
  await expect(other).not.toBeChecked();
  await openPage(screen, second);
  await expect(builtin).toBeChecked();
});

test("Unsaved rows of one project stay out of another", async ({ agent, context, screen }) => {
  const seeded = await seedSettings(screen, { variant: "skills-imported" });
  const second = await otherSettingsPath(screen);
  const skill = screen.getByRole("listitem", "fixture-a");
  const server = screen.getByRole("listitem", "docs");
  const denial = screen.getByRole("listitem", "tool web_search");
  const enabled = skill.getByLabel("Enabled");
  const on = server.getByLabel("On");
  const role = denial.getByLabel("Role");
  const confirm = screen.getByRole("button", "Confirm delete");
  await openPage(screen, `/projects/${seeded.projectId}/settings`);
  await expect(enabled).toBeChecked();
  await agent.act("Uncheck the Enabled checkbox of the skill fixture-a, without saving");
  await expect(enabled).not.toBeChecked();
  await agent.act("Check the On checkbox of the MCP server docs, without saving");
  await expect(on).toBeChecked();
  await agent.act(
    "Choose {role} in the Role list of the tool web_search, without clicking any button",
    { params: { role: "orchestrator" } },
  );
  await expect(role).toHaveValue("orchestrator");
  await agent.act("Click the Delete project button");
  await expect(confirm).toBeVisible();

  await navigateInApp(screen, second);
  await expect(screen).toHaveURL(second);
  await expect(confirm).toHaveCount(0);
  await expect(enabled).toBeChecked();
  await expect(on).not.toBeChecked();
  await expect(role).toHaveValue("all");
  const requests = await remoteRequestsOf(
    context,
    () =>
      agent.act(
        "Check the {role} checkbox under Roles of the skill fixture-a and click its Save button",
        { params: { role: "orchestrator" } },
      ),
    () => expect(skill.getByRole("button", "Save fixture-a")).toBeEnabled(),
  );
  expect(requests).toContain("setProjectSkill");
  await openPage(screen, second);
  await expect(enabled).toBeChecked();
  await expect(on).not.toBeChecked();
});
