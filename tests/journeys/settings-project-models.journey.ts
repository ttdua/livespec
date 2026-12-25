import { beforeEach, test, type WebContext, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedProject } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";
import { remoteName } from "../e2e/support/tracking.ts";

const HINT = "Applies to sessions opened afterwards.";

let settingsPath = "";

const section = (screen: WebScreen) => screen.locator('section[aria-labelledby="models-title"]');
/** The answer to the save, so the reload that follows cannot overtake it. */
const saved = (context: WebContext) =>
  context.waitForResponse((r) => remoteName(r.url) === "saveProjectModels");

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  settingsPath = `/projects/${await seedProject(screen)}/settings`;
});

test("Project models / Changing the mode", async ({ agent, context, screen }) => {
  await openPage(screen, settingsPath);
  const mode = section(screen).getByLabel("Mode");
  await expect(mode).toHaveValue("standard");
  const answered = saved(context);
  await agent.act("In the Models section, select {mode} as Mode and click its Save button", {
    params: { mode: "premium" },
  });
  expect((await answered).status).toBe(200);
  await expect(mode).toHaveValue("premium");
  await expect(section(screen).getByText(HINT)).toBeVisible();
  await openPage(screen, settingsPath);
  await expect(mode).toHaveValue("premium");
});

test("Project models / Turning frontier on", async ({ agent, context, screen }) => {
  await openPage(screen, settingsPath);
  const frontier = section(screen).getByLabel("Allow frontier models");
  await expect(frontier).not.toBeChecked();
  const answered = saved(context);
  await agent.act("In the Models section, check Allow frontier models and click its Save button");
  expect((await answered).status).toBe(200);
  await expect(frontier).toBeChecked();
  await openPage(screen, settingsPath);
  await expect(frontier).toBeChecked();
});
