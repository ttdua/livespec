import { beforeEach, describe, test } from "@e2e-dev/web";
import type { WebFixtures } from "@e2e-dev/web/engine";
import { expect, type TestFixtures } from "e2e";
import {
  resetFixture,
  seedAccounts,
  releaseClone,
  seedClone,
  seedConnection,
  seedEnvironment,
  seedOrchestratorModel,
  seedProjects,
  seedRepositories,
} from "./support/seed.ts";

type Ctx = Pick<TestFixtures & WebFixtures, "app" | "agent" | "screen">;
type Seeder = Parameters<typeof resetFixture>[0];

const BOB = "github:github.com:bob";
const WORK = "gitea:gitea.example.com:work";
const FULL = ["repo", "read:org"];
const MODEL = "anthropic/claude-opus-5";
const REPOS = [
  { name: "acme/api" },
  { name: "acme/web" },
  { name: "bob/notes" },
  { name: "acme/site", push: false },
];

// Every scenario resets the fixture and seeds only here, before the page is used.
beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

/** A connection with repositories and an orchestrator model: everything Add project needs. */
async function seedReady(browser: Seeder): Promise<void> {
  await seedAccounts(browser, { github: ["bob"], gitea: [] });
  await seedConnection(browser, { ref: BOB, scopes: FULL });
  await seedRepositories(browser, { connection: BOB, repos: REPOS });
  await seedOrchestratorModel(browser, MODEL);
}

describe("Project list", () => {
  beforeEach(async ({ browser }) => {
    await seedProjects(browser, [
      { name: "acme/api", connection: BOB },
      { name: "acme/web", connection: BOB },
    ]);
  });

  test("Project list / Projects are listed", async ({ app, screen }) => {
    await app.open("/");
    const rows = screen.getByRole("list", "Projects").getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("github.com/acme/api");
    await expect(rows.first()).toContainText(BOB);
    await expect(rows.last()).toContainText("github.com/acme/web");
    await expect(rows.last()).toContainText(BOB);
  });

  test("Project list / Opening a project", async ({ app, agent, screen, browser }) => {
    await app.open("/");
    await agent.act("Click the project github.com/acme/api in the project list");
    await expect(browser).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
    await expect(screen.getByRole("heading", "acme/api")).toBeVisible();
  });
});

describe("First-run steps", () => {
  test("First-run steps / Fresh install", async ({ app, screen }) => {
    await app.open("/");
    const environment = screen.getByRole("listitem", "Step Environment");
    const connections = screen.getByRole("listitem", "Step Connections");
    await expect(environment.getByText("ok", { exact: true })).toBeVisible();
    await expect(connections.getByText("no connection")).toBeVisible();
    await expect(connections.getByRole("link", "Connect an account")).toHaveAttribute(
      "href",
      "/connections",
    );
    await expect(screen.getByRole("button", "Add project")).toBeDisabled();
  });

  describe("with a connection", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: ["bob"], gitea: [] });
      await seedConnection(browser, { ref: BOB, scopes: FULL });
    });

    test("First-run steps / Ready to add", async ({ app, screen }) => {
      await app.open("/");
      await expect(
        screen.getByRole("listitem", "Step Environment").getByText("ok", { exact: true }),
      ).toBeVisible();
      await expect(
        screen.getByRole("listitem", "Step Connections").getByText("ok", { exact: true }),
      ).toBeVisible();
      await expect(screen.getByRole("link", "Add project").last()).toBeVisible();
      await expect(screen.getByRole("button", "Add project")).toBeHidden();
    });
  });
});

describe("Environment fix commands", () => {
  beforeEach(async ({ browser }) => {
    await seedEnvironment(browser, null);
  });

  test("Environment fix commands / Git missing", async ({ app, screen }) => {
    await app.open("/");
    const environment = screen.getByRole("listitem", "Step Environment");
    await expect(environment.getByText("git is missing.")).toBeVisible();
    await expect(
      environment.getByText(/^(brew install git|sudo apt-get install git)$/),
    ).toBeVisible();
    await expect(screen.getByRole("button", "Add project")).toBeDisabled();
  });
});

describe("Connections screen", () => {
  describe("GitHub scope missing", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: ["bob"], gitea: [] });
      await seedConnection(browser, { ref: BOB, scopes: ["repo"] });
    });

    test("Connections screen / Missing scope shows the fix command", async ({ app, screen }) => {
      await app.open("/connections");
      await expect(screen.getByText("read:org", { exact: true })).toBeVisible();
      await expect(
        screen.getByText("gh auth refresh -h github.com -u bob -s read:org", { exact: true }),
      ).toBeVisible();
    });
  });

  describe("Gitea scope missing", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: [], gitea: ["work"] });
      await seedConnection(browser, { ref: WORK, scopes: ["read:user"] });
    });

    test("Connections screen / Gitea missing scope shows the token steps", async ({
      app,
      screen,
    }) => {
      await app.open("/connections");
      await expect(screen.getByText("write:issue", { exact: true })).toBeVisible();
      await expect(screen.getByText("Then update the tea login:")).toBeVisible();
      await expect(screen.getByText(/tea login delete work/)).toBeVisible();
    });
  });
});

describe("Connect an account", () => {
  describe("a GitHub account is offered", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: ["bob"], gitea: [] });
    });

    test("Connect an account / Connect a GitHub account", async ({ app, agent, screen }) => {
      await app.open("/connections");
      await agent.act(
        "Click the Connect button next to the Connections heading to open the dialog",
      );
      await expect(screen.getByRole("radio", "bob github.com")).toBeVisible();
      await agent.act(
        "Select the radio button of the account {user} in the Connect an account dialog",
        { params: { user: "bob" } },
      );
      await expect(screen.getByRole("radio", "bob github.com")).toBeChecked();
      await agent.act("Press the Connect button inside the dialog");
      await expect(screen.getByText(BOB, { exact: true })).toBeVisible();
      await expect(screen.getByText("All required scopes granted")).toBeVisible();
    });
  });

  describe("gh cannot be started", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: [], gitea: ["work"], ghFails: "unavailable" });
    });

    test("Connect an account / gh unavailable", async ({ app, agent, screen }) => {
      await app.open("/connections");
      await agent.act(
        "Click the Connect button next to the Connections heading to open the dialog",
      );
      const dialog = screen.getByRole("dialog");
      await expect(dialog.getByText("work", { exact: true })).toBeVisible();
      await expect(dialog.getByText(/GitHub accounts could not be read/)).toBeVisible();
    });
  });

  describe("the account vanishes after it was offered", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: ["bob"], gitea: [], dropAfterListings: 1 });
    });

    test("Connect an account / Connect fails", async ({ app, agent, screen }) => {
      await app.open("/connections");
      await agent.act(
        "Click the Connect button next to the Connections heading to open the dialog",
      );
      await expect(screen.getByRole("radio", "bob github.com")).toBeVisible();
      await agent.act(
        "Select the radio button of the account {user} in the Connect an account dialog",
        { params: { user: "bob" } },
      );
      await expect(screen.getByRole("radio", "bob github.com")).toBeChecked();
      await agent.act("Press the Connect button inside the dialog");
      await expect(
        screen
          .getByRole("dialog")
          .getByText(/not-found/)
          .first(),
      ).toBeVisible();
      await expect(screen.getByText(BOB, { exact: true })).toBeHidden();
    });
  });
});

describe("Check again", () => {
  describe("the scope was fixed after the last check", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: ["bob"], gitea: [] });
      await seedConnection(browser, { ref: BOB, scopes: ["repo"] });
      await seedConnection(browser, { ref: BOB, scopes: FULL });
    });

    test("Check again / Scope fixed and checked again", async ({ app, agent, screen }) => {
      await app.open("/connections");
      await expect(screen.getByText("read:org", { exact: true })).toBeVisible();
      await agent.act("Press Check again on the connection {ref}", { params: { ref: BOB } });
      await expect(screen.getByText("All required scopes granted")).toBeVisible();
      await expect(screen.getByText(/gh auth refresh/)).toBeHidden();
    });
  });

  describe("the next check fails", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: ["bob"], gitea: [] });
      await seedConnection(browser, { ref: BOB, scopes: FULL });
      await seedConnection(browser, { ref: BOB, scopes: FULL, checkFails: "unavailable" });
    });

    test("Check again / Check fails", async ({ app, agent, screen }) => {
      await app.open("/connections");
      await expect(screen.getByText("All required scopes granted")).toBeVisible();
      await agent.act("Press Check again on the connection {ref}", { params: { ref: BOB } });
      await expect(screen.getByText("Check failed: unavailable")).toBeVisible();
      await expect(screen.getByText("All required scopes granted")).toBeVisible();
    });
  });
});

describe("Add project", () => {
  describe("repositories are reachable", () => {
    beforeEach(async ({ browser }) => {
      await seedReady(browser);
    });

    test("Repository search / Search narrows the list", async ({ app, agent, screen }) => {
      await app.open("/projects/new");
      await agent.act("Choose the connection {connection} in the Connection dropdown", {
        params: { connection: BOB },
      });
      await expect(screen.getByRole("radio", "acme/api")).toBeVisible();
      await agent.act("Type {text} into the Search repositories box", { params: { text: "acme" } });
      const results = screen.getByRole("list", "Repositories").getByRole("listitem");
      await expect(results).toHaveCount(3);
      await expect(results.nth(0)).toContainText("acme/api");
      await expect(results.nth(1)).toContainText("acme/web");
      await expect(results.nth(2)).toContainText("acme/site");
    });

    test("Repository permission in search results / Read-only repository cannot be picked", async ({
      app,
      agent,
      screen,
    }) => {
      await app.open("/projects/new");
      await agent.act("Choose the connection {connection} in the Connection dropdown", {
        params: { connection: BOB },
      });
      await expect(screen.getByRole("radio", "acme/api")).toBeVisible();
      await agent.act("Type {text} into the Search repositories box", { params: { text: "site" } });
      await expect(screen.getByRole("radio", "acme/site Missing push access")).toBeDisabled();
      await expect(screen.getByText("Missing push access")).toBeVisible();
    });

    test("Add project routes / New is not a project id", async ({ app, screen, browser }) => {
      await app.open("/projects/new");
      await expect(browser).toHaveURL(/\/projects\/new$/);
      await expect(screen.getByLabel("Orchestrator model")).toBeVisible();
      await expect(screen.getByText("Project not found")).toBeHidden();
    });
  });

  describe("a repository was created after the listing was cached", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: ["bob"], gitea: [] });
      await seedConnection(browser, { ref: BOB, scopes: FULL });
      await seedRepositories(browser, {
        connection: BOB,
        repos: REPOS,
        afterListing: [{ name: "acme/new" }],
      });
      await seedOrchestratorModel(browser, MODEL);
    });

    test("Repository search / Refresh lists again", async ({ app, agent, screen }) => {
      await app.open("/projects/new");
      await agent.act("Choose the connection {connection} in the Connection dropdown", {
        params: { connection: BOB },
      });
      await expect(screen.getByRole("radio", "acme/api")).toBeVisible();
      await agent.act("Type {text} into the Search repositories box", { params: { text: "new" } });
      await expect(screen.getByText("No repository matches.")).toBeVisible();
      await agent.act("Press the Refresh button next to the search box");
      await expect(screen.getByRole("radio", "acme/new")).toBeVisible();
    });
  });

  describe("no orchestrator model", () => {
    beforeEach(async ({ browser }) => {
      await seedAccounts(browser, { github: ["bob"], gitea: [] });
      await seedConnection(browser, { ref: BOB, scopes: FULL });
      await seedRepositories(browser, { connection: BOB, repos: [{ name: "acme/api" }] });
    });

    test("Empty orchestrator pool / No orchestrator model", async ({ app, agent, screen }) => {
      await app.open("/projects/new");
      await expect(screen.getByText(/No orchestrator model exists/)).toBeVisible();
      await expect(screen.getByRole("link", "Add one in Settings → Pools")).toHaveAttribute(
        "href",
        "/settings/pools",
      );
      await agent.act("Choose the connection {connection} in the Connection dropdown", {
        params: { connection: BOB },
      });
      await expect(screen.getByRole("radio", "acme/api")).toBeVisible();
      await agent.act(
        "Select the radio button of the repository {repository} in the Repositories list",
        { params: { repository: "acme/api" } },
      );
      await expect(screen.getByRole("radio", "acme/api")).toBeChecked();
      await agent.act("Press the Add project button");
      await expect(screen.getByText("Choose an orchestrator model.")).toBeVisible();
    });
  });
});

/** The user fills Add project and submits it: one goal per act, each checked on screen. */
async function addThroughForm({ app, agent, screen }: Ctx, repository: string): Promise<void> {
  await app.open("/projects/new");
  await agent.act("Choose the connection {connection} in the Connection dropdown", {
    params: { connection: BOB },
  });
  await expect(screen.getByRole("radio", repository)).toBeVisible();
  await agent.act(
    "Select the radio button of the repository {repository} in the Repositories list",
    { params: { repository } },
  );
  await expect(screen.getByRole("radio", repository)).toBeChecked();
  await agent.act("Choose the orchestrator model {model} in the Orchestrator model dropdown", {
    params: { model: MODEL },
  });
  await expect(screen.getByLabel("Orchestrator model")).toHaveValue(MODEL);
  await agent.act("Press the Add project button");
}

describe("Adding a project", () => {
  describe("the clone succeeds", () => {
    beforeEach(async ({ browser }) => {
      await seedReady(browser);
      await seedClone(browser, "succeed");
    });

    test("Add a project / Project is added and cloned", async ({ app, agent, screen }) => {
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText("Project ready")).toBeVisible();
      await app.open("/");
      await expect(screen.getByText("/home/u/ls_projects/acme/api", { exact: true })).toBeVisible();
      await expect(screen.getByText("github.com/acme/api", { exact: true })).toBeVisible();
    });

    test("Initialise specs offer / Offer after the first clone", async ({ app, agent, screen }) => {
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText("Project ready")).toBeVisible();
      await expect(screen.getByRole("button", "Initialise specs")).toBeDisabled();
      await expect(screen.getByText("Available once spec init ships")).toBeVisible();
    });
  });

  describe("the repository is already a project", () => {
    beforeEach(async ({ browser }) => {
      await seedReady(browser);
      await seedProjects(browser, [{ name: "acme/api", connection: BOB }]);
    });

    test("Add a project / Repository already added", async ({ app, agent, screen, browser }) => {
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText(/already exists/)).toBeVisible();
      await expect(browser).toHaveURL(/\/projects\/new$/);
    });
  });

  describe("the clone reports receiving 40 and then 100", () => {
    beforeEach(async ({ browser }) => {
      await seedReady(browser);
      await seedClone(browser, "pause-at:40");
    });

    test("Clone progress and Cancel / Progress is shown", async ({
      app,
      agent,
      screen,
      browser,
    }) => {
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText("receiving")).toBeVisible();
      await expect(screen.getByText("40%")).toBeVisible();
      await releaseClone(browser);
      await expect(screen.getByText("Project ready")).toBeVisible();
      await expect(screen.getByRole("link", "Open project")).toBeVisible();
    });
  });

  describe("the clone is held at receiving", () => {
    beforeEach(async ({ browser }) => {
      await seedReady(browser);
      await seedClone(browser, "pause-at:60");
    });

    test("Clone progress and Cancel / Cancel a running clone", async ({ app, agent, screen }) => {
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText("60%")).toBeVisible();
      await agent.act("Press the Cancel button on the clone progress page");
      await expect(screen.getByText("Clone cancelled")).toBeVisible();
      await app.open("/");
      await expect(screen.getByRole("list", "First run steps")).toBeVisible();
      await expect(screen.getByRole("list", "Projects")).toBeHidden();
    });

    test("Clone progress and Cancel / Reload during a clone", async ({
      app,
      agent,
      screen,
      browser,
    }) => {
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText("60%")).toBeVisible();
      // Opening the progress page's own URL again simulates the reload.
      await app.open(await browser.url());
      await expect(screen.getByText("receiving")).toBeVisible();
      await expect(screen.getByText("60%")).toBeVisible();
    });
  });

  describe("the clone fails with unauthorized, then succeeds", () => {
    beforeEach(async ({ browser }) => {
      await seedReady(browser);
      await seedClone(browser, "fail:unauthorized", "succeed");
    });

    test("Failed or cancelled clone removes the project / Wrong token", async ({
      app,
      agent,
      screen,
    }) => {
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText("Clone failed: unauthorized")).toBeVisible();
      await expect(screen.getByRole("link", "Back to Add project")).toHaveAttribute(
        "href",
        "/projects/new",
      );
      await app.open("/");
      await expect(screen.getByRole("list", "Projects")).toBeHidden();
    });

    test("Failed or cancelled clone removes the project / Retry after a failure", async ({
      app,
      agent,
      screen,
    }) => {
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText("Clone failed: unauthorized")).toBeVisible();
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText("Project ready")).toBeVisible();
    });
  });

  describe("the folder already holds a clone", () => {
    beforeEach(async ({ browser }) => {
      await seedReady(browser);
      await seedClone(browser, "existing");
    });

    test("Failed or cancelled clone removes the project / Existing clone is reused", async ({
      app,
      agent,
      screen,
    }) => {
      await addThroughForm({ app, agent, screen }, "acme/api");
      await expect(screen.getByText("Project ready")).toBeVisible();
    });
  });
});
