import { beforeEach, test, type WebFixtures, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenLoaded } from "../../e2e/pending.ts";
import { openLoaded } from "./support/loaded-screen.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { seedSettings } from "./support/settings-seed.ts";
import { openSettled } from "./support/settled-page.ts";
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

  await openSettled(page, "/settings?tab=app");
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
  await openSettled(session.screen, "/settings?tab=app");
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
  await openSettled(screen, "/settings?tab=mcp");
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
  await openSettled(screen, `/projects/${seeded.projectId}/settings`);
  await expect(screen.getByRole("button", "Delete project")).toBeVisible();
  await agent.act("Click the Delete project button");
  await expect(screen.getByRole("button", "Confirm delete")).toBeFocused();
  await agent.act("Click the Cancel button");
  await expect(screen.getByRole("button", "Delete project")).toBeFocused();
});

test("Disabled delete button is described", async ({ screen }) => {
  const seeded = await seedSettings(screen);
  await openSettled(screen, `/projects/${seeded.heldProjectId}/settings`);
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
  await openSettled(screen, `/projects/${seeded.projectId}/settings`);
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
  await openSettled(screen, `/projects/${seeded.heldProjectId}/settings`);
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
  await openSettled(screen, "/");
  await expect(screen.getByText("github.com/acme/settings-held", { exact: false })).toBeVisible();
});

test("Already deleted project", async ({ agent, context, launch, screen }) => {
  const seeded = await seedSettings(screen);
  const path = `/projects/${seeded.projectId}/settings`;
  await openLoaded(context, screen, path, ["waitingForYou"]);
  await whenLoaded(screen);
  await expect(screen.getByRole("button", "Delete project")).toBeVisible();

  const other = await launch({ name: "other" });
  await openSettled(other.screen, path);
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
