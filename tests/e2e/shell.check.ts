import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { openLoaded } from "./support/loaded-screen.ts";
import { setAttention } from "./support/notifications-seed.ts";
import { seedProject } from "./support/projects-seed.ts";
import { quietFor } from "./support/quiet-window.ts";

test("unknown project", async ({ request, screen }) => {
  const response = await request.get("/projects/prj-does-not-exist");
  expect(response.status).toBe(404);
  await screen.navigate("/projects/prj-does-not-exist");
  await expect(screen.getByText("Project not found", { exact: false })).toBeVisible();
});

test("malformed project id", async ({ request, screen }) => {
  const response = await request.get("/projects/not%20an%20id");
  expect(response.status).toBe(404);
  await screen.navigate("/projects/not%20an%20id");
  await expect(screen.getByText("Project not found", { exact: false })).toBeVisible();
});

test("default view is Changes", async ({ screen }) => {
  const id = await seedProject(screen);
  await screen.navigate(`/projects/${id}`);
  await expect(screen.getByText("acme/demo", { exact: false })).toBeVisible();
  const links = screen.getByRole("navigation", "Project views").getByRole("link");
  await expect(links).toHaveText(["Shapings", "Changes", "Specs"]);
  await expect(screen.getByRole("link", "Changes")).toHaveAttribute("aria-current", "page");
});

test("badge shows the count", async ({ screen }) => {
  const id = await seedProject(screen);
  await setAttention(screen, id, 2);
  await screen.navigate(`/projects/${id}`);
  await expect(screen.getByText("2 waiting for you", { exact: false })).toBeVisible();
});

test("badge hidden at zero", async ({ context, screen }) => {
  const id = await seedProject(screen);
  await setAttention(screen, id, 0);
  await openLoaded(context, screen, `/projects/${id}`, ["waitingForYou"]);
  await expect(screen.getByText("acme/demo", { exact: false })).toBeVisible();
  // The count arrives over a live query: without a window a badge would not have shown yet.
  await quietFor(1000, "no badge appears once the live count has arrived");
  await expect(screen.getByText(/waiting for you/)).toHaveCount(0);
  await setAttention(screen, id, 1);
  await expect(screen.getByText("1 waiting for you", { exact: false })).toBeVisible();
});
