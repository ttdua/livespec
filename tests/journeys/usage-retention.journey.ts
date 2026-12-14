import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedUsage } from "./support/seed.ts";

beforeEach(async ({ app, browser }) => {
  await app.open("/");
  await resetFixture(browser);
  await seedUsage(browser);
});

test("Retention setting / Change the retention", async ({ app, agent, screen }) => {
  await app.open("/usage");
  await expect(screen.getByLabel("Retention (days)")).toHaveValue("92");
  await agent.act("Set Retention (days) to {days} and click Save", { params: { days: "30" } });
  // reopen the page: the saved value comes from the server, not from the typed text
  await app.open("/usage");
  await expect(screen.getByLabel("Retention (days)")).toHaveValue("30");
});

test("Retention setting / Retention out of range", async ({ app, agent, screen }) => {
  await app.open("/usage");
  await expect(screen.getByLabel("Retention (days)")).toHaveValue("92");
  await agent.act("Set Retention (days) to {days} and click Save", { params: { days: "0" } });
  const days = screen.getByRole("spinbutton", /^Retention/);
  await expect(days).toHaveAttribute("aria-invalid", "true");
  await expect(days).toHaveAttribute("aria-describedby", /-days-error$/);
  await expect(screen.getByRole("alert")).toHaveText("must be an integer 1-3650");
  await app.open("/usage");
  await expect(screen.getByLabel("Retention (days)")).toHaveValue("92");
});
