import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedUsage } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
  await seedUsage(screen);
});

test("Price settings / Override prices an unpriced model", async ({ agent, screen }) => {
  await openPage(screen, "/usage?view=breakdown&by=model");
  const row = screen.getByRole("row").filter({ hasText: "fixture-c/unpriced" }).first();
  await expect(row).toContainText("Unpriced");
  await agent.act(
    "In the price override form set Model id to {model} and Input, Output, Cache read and Cache write to {rate}, then click Set price",
    { params: { model: "fixture-c/unpriced", rate: "1" } },
  );
  await expect(screen.getByText(/fixture-c\/unpriced: input 1, output 1/)).toBeVisible();
  await expect(row).not.toContainText("Unpriced");
  await expect(row).toContainText("$0.50");
});

test("Price settings / Alias maps a model", async ({ agent, screen }) => {
  await openPage(screen, "/usage?view=breakdown&by=model");
  const row = screen.getByRole("row").filter({ hasText: "fixture-c/unpriced" }).first();
  await expect(row).toContainText("Unpriced");
  await agent.act("In the alias form set From to {from} and To to {to}, then click Set alias", {
    params: { from: "fixture-c/unpriced", to: "fixture-a/m1" },
  });
  await expect(screen.getByText("fixture-c/unpriced → fixture-a/m1")).toBeVisible();
  await expect(row).not.toContainText("Unpriced");
});

test("Price settings / Remove an override", async ({ agent, screen }) => {
  await openPage(screen, "/usage?view=breakdown&by=model");
  const row = screen.getByRole("row").filter({ hasText: "fixture-b/m2" }).first();
  await expect(row).not.toContainText("Unpriced");
  await agent.act("Click Remove next to the price override fixture-b/m2");
  await expect(screen.getByText(/fixture-b\/m2: input/)).toHaveCount(0);
  await expect(row).toContainText("Unpriced");
});

test("Price settings / Remove an alias", async ({ agent, screen }) => {
  await openPage(screen, "/usage?view=breakdown&by=model");
  const row = screen.getByRole("row").filter({ hasText: "fixture-d/proxy" }).first();
  await expect(row).not.toContainText("Unpriced");
  await agent.act("Click Remove next to the alias fixture-d/proxy");
  await expect(screen.getByText("fixture-d/proxy → fixture-a/m1")).toHaveCount(0);
  await expect(row).toContainText("Unpriced");
});

test("Price settings / Refused rate is shown on its field", async ({ agent, screen }) => {
  await openPage(screen, "/usage");
  await expect(screen.getByLabel("Input")).toBeVisible();
  await agent.act(
    "In the price override form set Model id to {model}, Input to {input} and Output, Cache read and Cache write to {rate}, then click Set price",
    { params: { model: "fixture-z/refused", input: "-1", rate: "1" } },
  );
  const input = screen.getByRole("spinbutton", /^Input/);
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAttribute("aria-describedby", /-input-0$/);
  await expect(screen.getByRole("alert")).toContainText("must be a finite number of at least 0");
  await expect(screen.getByText(/fixture-z\/refused: input/)).toHaveCount(0);
});

test("Price settings / Self alias is refused", async ({ agent, screen }) => {
  await openPage(screen, "/usage");
  await expect(screen.getByLabel("To")).toBeVisible();
  await agent.act("In the alias form set From to {id} and To to {id}, then click Set alias", {
    params: { id: "a/x" },
  });
  await expect(screen.getByRole("alert")).toContainText(
    "an alias must not map a model onto itself",
  );
  await expect(screen.getByText("a/x → a/x")).toHaveCount(0);
});
