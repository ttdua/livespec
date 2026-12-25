import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedSettings } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

let projectId = "";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  projectId = (await seedSettings(screen)).projectId;
});

test("Writable folders section / Save a writable folder", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/settings`);
  const section = screen.getByRole("region", "Writable folders");
  const folders = section.getByLabel("Folders, one per line");
  await expect(folders).toHaveValue("");
  await agent.act("In the Writable folders section enter {folder} and click Save folders", {
    params: { folder: "node_modules/.cache" },
  });
  await expect(folders).toHaveValue("node_modules/.cache");
  await expect(section.getByRole("button", "Save folders")).toBeEnabled();
  await openPage(screen, `/projects/${projectId}/settings`);
  await expect(folders).toHaveValue("node_modules/.cache");
});

test("Writable folders section / Refused writable folder", async ({ agent, screen }) => {
  await openPage(screen, `/projects/${projectId}/settings`);
  const section = screen.getByRole("region", "Writable folders");
  const folders = section.getByLabel("Folders, one per line");
  await expect(folders).toHaveValue("");
  await agent.act("In the Writable folders section enter {folder} and click Save folders", {
    params: { folder: "../outside" },
  });
  await expect(section.getByRole("alert")).toContainText("../outside: ");
  await expect(folders).toHaveValue("../outside");
  await openPage(screen, `/projects/${projectId}/settings`);
  await expect(folders).toHaveValue("");
});
