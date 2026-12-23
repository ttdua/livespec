import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture } from "./support/seed.ts";
import { openPage } from "./support/open-page.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

test("Draft answers persist / Draft survives closing", async ({ agent, screen }) => {
  await openPage(screen, "/?d=fixture:dr1");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await agent.act(
    "Select the Option B radio button, type {notes} into the Notes field, then press Escape to close the dialog",
    { params: { notes: "my notes" } },
  );
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await openPage(screen, "/?d=fixture:dr1");
  await expect(screen.getByLabel("Notes")).toHaveValue("my notes");
  await expect(screen.getByRole("radio", "Option B")).toBeChecked();
});

test("Draft answers persist / Draft survives a reload", async ({ agent, screen }) => {
  await openPage(screen, "/?d=fixture:dr2");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await agent.act("Type {notes} into the Notes field, then press Escape to close the dialog", {
    params: { notes: "after reload" },
  });
  await expect(screen.getByRole("dialog")).toHaveCount(0);
  await openPage(screen, "/?d=fixture:dr2");
  await expect(screen.getByLabel("Notes")).toHaveValue("after reload");
});

test("Deep links / Reloading a deep link reopens the stack", async ({ agent, screen }) => {
  await openPage(screen, "/?d=fixture:l1");
  await expect(screen.getByRole("dialog")).toHaveCount(1);
  await agent.act("Click the related item Spec l1 in the open dialog");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await openPage(screen, "/?d=fixture:l1&d=fixture:l1-spec");
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  await expect(screen.getByRole("dialog").last().getByRole("navigation", "breadcrumb")).toHaveText(
    /Fixture l1\s*›\s*Fixture l1-spec/,
  );
});
