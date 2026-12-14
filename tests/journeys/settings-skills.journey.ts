import { beforeEach, describe, test } from "@e2e-dev/web";
import { expect, unique } from "e2e";
import { resetFixture, seedSettings, type SeededSettings } from "./support/seed.ts";

let seeded: SeededSettings;

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
});

describe("fresh library", () => {
  beforeEach(async ({ browser }) => {
    seeded = await seedSettings(browser);
  });

  test("Skill library management / Import a folder source", async ({ app, agent, screen }) => {
    await app.open("/settings?tab=skills");
    await expect(screen.getByRole("heading", "Skills")).toBeVisible();
    await agent.act(
      "Choose Folder as the source kind, enter the folder path {path} and click Import",
      {
        params: { path: unique(seeded.skillFolders.pair) },
      },
    );
    await expect(screen.getByRole("cell", "fixture-a")).toBeVisible();
    await expect(screen.getByRole("cell", "fixture-b")).toBeVisible();
    await expect(screen.getByRole("cell", "folder")).toBeVisible();
    await expect(
      screen
        .getByRole("row")
        .filter({ has: screen.getByRole("cell", "fixture-a") })
        .getByRole("cell", "1"),
    ).toBeVisible();
    await expect(
      screen
        .getByRole("row")
        .filter({ has: screen.getByRole("cell", "fixture-b") })
        .getByRole("cell", "1"),
    ).toBeVisible();
  });

  test("Skill library management / Folder outside home is refused", async ({
    app,
    agent,
    screen,
  }) => {
    await app.open("/settings?tab=skills");
    await expect(screen.getByRole("heading", "Skills")).toBeVisible();
    await agent.act(
      "Choose Folder as the source kind, enter the folder path {path} and click Import",
      {
        params: { path: unique(seeded.skillFolders.outside) },
      },
    );
    await expect(screen.getByText("The folder must be inside your home folder.")).toBeVisible();
    await expect(screen.getByText("No sources yet.")).toBeVisible();
  });

  test("Skill library management / Import failure is named", async ({ app, agent, screen }) => {
    await app.open("/settings?tab=skills");
    await expect(screen.getByRole("heading", "Skills")).toBeVisible();
    await agent.act(
      "Choose Folder as the source kind, enter the folder path {path} and click Import",
      {
        params: { path: unique(seeded.skillFolders.empty) },
      },
    );
    await expect(screen.getByText("No skills found in this source.")).toBeVisible();
    await expect(screen.getByText("No sources yet.")).toBeVisible();
  });
});

describe("imported library", () => {
  beforeEach(async ({ browser }) => {
    seeded = await seedSettings(browser, "skills-imported");
  });

  test("Skill library management / Unchanged update", async ({ app, agent, screen }) => {
    await app.open("/settings?tab=skills");
    await expect(screen.getByRole("cell", "fixture-a")).toBeVisible();
    await agent.act("Click Update on the source row");
    await expect(screen.getByText("Already up to date.")).toBeVisible();
    await expect(
      screen
        .getByRole("row")
        .filter({ has: screen.getByRole("cell", "fixture-a") })
        .getByRole("cell", "1"),
    ).toBeVisible();
  });
});

describe("changed skill", () => {
  beforeEach(async ({ browser }) => {
    seeded = await seedSettings(browser, "skill-changed");
  });

  test("Skill library management / Update creates a new version", async ({
    app,
    agent,
    screen,
  }) => {
    await app.open("/settings?tab=skills");
    await expect(screen.getByRole("cell", "fixture-a")).toBeVisible();
    await agent.act("Click Update on the source row");
    await expect(screen.getByText("Updated: fixture-a")).toBeVisible();
    await expect(
      screen
        .getByRole("row")
        .filter({ has: screen.getByRole("cell", "fixture-a") })
        .getByRole("cell", "2"),
    ).toBeVisible();
    await agent.act("Open the Versions of fixture-a");
    await expect(
      screen
        .getByRole("row")
        .filter({ has: screen.getByRole("cell", "fixture-a") })
        .getByRole("listitem"),
    ).toHaveText([/^v2 · /, /^v1 · /]);
  });
});
