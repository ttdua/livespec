import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedUsage } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  await seedUsage(screen);
});

test("Retention setting / Change the retention", async ({ agent, screen }) => {
  await openPage(screen, "/usage");
  await expect(screen.getByLabel("Retention (days)")).toHaveValue("92");
  await agent.act("Set Retention (days) to {days} and click Save", { params: { days: "30" } });
  // reopen the page: the saved value comes from the server, not from the typed text
  await openPage(screen, "/usage");
  await expect(screen.getByLabel("Retention (days)")).toHaveValue("30");
});

test("Retention setting / Retention out of range", async ({ agent, screen }) => {
  await openPage(screen, "/usage");
  await expect(screen.getByLabel("Retention (days)")).toHaveValue("92");
  await agent.act("Set Retention (days) to {days} and click Save", { params: { days: "0" } });
  const days = screen.getByRole("spinbutton", /^Retention/);
  await expect(days).toHaveAttribute("aria-invalid", "true");
  await expect(days).toHaveAttribute("aria-describedby", /-days-error$/);
  await expect(screen.getByRole("alert")).toHaveText("must be an integer 1-3650");
  await openPage(screen, "/usage");
  await expect(screen.getByLabel("Retention (days)")).toHaveValue("92");
});
