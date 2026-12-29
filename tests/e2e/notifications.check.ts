import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { seedWaitingRequest, setAttention } from "./support/notifications-seed.ts";
import { seedProject } from "./support/projects-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { openPage } from "../../e2e/pending.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

test("Waiting request is shown in the page", async ({ screen }) => {
  const id = await seedProject(screen);
  await openPage(screen, `/projects/${id}`);
  await expect(screen.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(screen).not.toHaveTitle(/\(/);
  await seedWaitingRequest(screen, { projectId: id, requestId: "r1" });
  await expect(screen).toHaveTitle(/^\(1\) /);
  await expect(screen.getByText("1 waiting for you")).toBeVisible();
});

test("Header offers no notification control", async ({ screen }) => {
  const id = await seedProject(screen);
  await openPage(screen, `/projects/${id}`);
  await expect(screen.getByRole("heading", { level: 1 })).toBeVisible();
  for (const text of [
    "Turn on notifications",
    "Notifications on",
    "Notifications blocked by the browser",
  ]) {
    await expect(screen.getByText(text, { exact: false })).toHaveCount(0);
  }
});

test("No prefix at zero", async ({ screen }) => {
  const id = await seedProject(screen);
  await setAttention(screen, id, 1);
  await openPage(screen, `/projects/${id}`);
  await expect(screen).toHaveTitle(/^\(1\) /);
  await setAttention(screen, id, 0);
  await expect(screen).not.toHaveTitle(/^\(/);
});
