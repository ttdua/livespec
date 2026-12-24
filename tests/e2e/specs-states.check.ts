import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { seedProject } from "./support/projects-seed.ts";
import { openSettled } from "./support/settled-page.ts";
import { seedSpecs } from "./support/specs-seed.ts";

test("a project without docs reads None in every section", async ({ screen }) => {
  const id = await seedProject(screen, "specs-empty");
  await openSettled(screen, `/projects/${id}/specs`);
  await expect(screen.getByRole("heading", "Capabilities", { exact: false })).toBeVisible();
  await expect(screen.getByRole("main").getByText("None")).toHaveCount(5);
});

test("a removed item opens the not found dialog", async ({ screen }) => {
  const id = await seedSpecs(screen, "specs-missing");
  await screen.navigate(`/?d=spec-term:${id}~missing`);
  const dialog = screen.getByRole("dialog").last();
  await expect(dialog.getByText("Not found", { exact: false })).toBeVisible();
  await expect(dialog).toContainText("spec-term");
  await expect(dialog).toContainText("missing");
});
