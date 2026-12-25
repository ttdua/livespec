import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedPools } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

const POOLS = "/settings/pools";

/** One checked runtime `pi`, which offers `model-a` and `model-b`; both start disabled without a tier. */
const PI = { runtimes: [{ id: "pi", command: "pi-acp" }] };

/** `model-a` of `pi` with tier `broad` and every score 0.5 from a decider. */
const SCORED: Parameters<typeof seedPools>[1] = {
  ...PI,
  models: [{ agentId: "pi", modelId: "model-a", scoring: { tier: "broad" } }],
};

const OPEN_FORM = "Click the Edit pi/model-a button";

const modelRow = (screen: WebScreen) => screen.locator('li[aria-label="pi/model-a"]');
const scoresOf = (screen: WebScreen) => screen.locator('li[aria-label="pi/model-a"] dl');
const modelForm = (screen: WebScreen) => screen.getByRole("form", "Edit pi/model-a");

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

test("Worker model list / Model values and sources", async ({ screen }) => {
  await seedPools(screen, SCORED);
  await openPage(screen, POOLS);
  const row = modelRow(screen);
  await expect(row).toContainText("Tier: broad (decider)");
  await expect(row.getByText("Efforts: low, high, xhigh", { exact: true })).toBeVisible();
});

test("Worker model list / New model needs a tier", async ({ agent, screen }) => {
  await seedPools(screen, PI);
  await openPage(screen, POOLS);
  const row = modelRow(screen);
  await expect(row.getByRole("status")).toHaveText("Not used: disabled");
  await agent.act(OPEN_FORM);
  await expect(modelForm(screen)).toBeVisible();
  await agent.act("In the Edit pi/model-a form, check Enabled and click Save");
  await expect(row.getByRole("status")).toHaveText("Not used: no tier");
  await openPage(screen, POOLS);
  await expect(row.getByRole("status")).toHaveText("Not used: no tier");
});

test("Worker model list / Failed runtime check is the reason", async ({ screen }) => {
  await seedPools(screen, {
    runtimes: [{ id: "pi", command: "decay-acp", checks: 2 }],
    models: [{ agentId: "pi", modelId: "model-a", enabled: true, scoring: { tier: "broad" } }],
  });
  await openPage(screen, POOLS);
  const row = modelRow(screen);
  await expect(row).toContainText("Enabled");
  await expect(row).toContainText("Tier: broad (decider)");
  await expect(row.getByRole("status")).toHaveText("Not used: check failed");
});

test("Worker model edits / A user score replaces the decider's", async ({ agent, screen }) => {
  await seedPools(screen, SCORED);
  await openPage(screen, POOLS);
  await expect(modelRow(screen)).toContainText("Tier: broad (decider)");
  await agent.act(OPEN_FORM);
  const form = modelForm(screen);
  await expect(form).toBeVisible();
  await agent.act("In the Edit pi/model-a form, click Scores to show the score fields");
  await expect(form.getByLabel("backend")).toHaveValue("0.5");
  await expect(
    form.getByText("Changing one score makes you the source of all scores of this model."),
  ).toBeVisible();
  await agent.act("In the Edit pi/model-a form, set backend to {score} and click Save", {
    params: { score: "0.9" },
  });
  await expect(form).toHaveCount(0);
  await openPage(screen, POOLS);
  await expect(modelRow(screen)).toContainText("Tier: broad (decider)");
  await agent.act("Click Scores below pi/model-a to show its scores");
  const scores = scoresOf(screen);
  await expect(scores).toContainText("backend 0.9 (user)");
  await expect(scores).toContainText("frontend 0.5 (user)");
  await expect(scores.getByText(/\(decider\)/)).toHaveCount(0);
});

test("Worker model edits / Untouched values keep their source", async ({ agent, screen }) => {
  await seedPools(screen, SCORED);
  await openPage(screen, POOLS);
  const row = modelRow(screen);
  await expect(row).toContainText("Tier: broad (decider)");
  await agent.act(OPEN_FORM);
  await expect(modelForm(screen)).toBeVisible();
  await agent.act("In the Edit pi/model-a form, set Session limit to {limit} and click Save", {
    params: { limit: "3" },
  });
  await expect(modelForm(screen)).toHaveCount(0);
  await openPage(screen, POOLS);
  await expect(row.getByText("Limit: 3", { exact: true })).toBeVisible();
  await expect(row).toContainText("Tier: broad (decider)");
});

test("Worker model edits / Making a model usable", async ({ agent, screen }) => {
  await seedPools(screen, PI);
  await openPage(screen, POOLS);
  const row = modelRow(screen);
  await expect(row.getByRole("status")).toHaveText("Not used: disabled");
  await agent.act(OPEN_FORM);
  await expect(modelForm(screen)).toBeVisible();
  await agent.act(
    "In the Edit pi/model-a form, check Enabled, select {tier} as Tier and click Save",
    { params: { tier: "deep" } },
  );
  await expect(row.getByRole("status")).toHaveText("Used");
  await openPage(screen, POOLS);
  await expect(row).toContainText("Tier: deep (user)");
  await expect(row.getByRole("status")).toHaveText("Used");
});

test("Worker model validation / Score outside the range is refused", async ({ agent, screen }) => {
  await seedPools(screen, SCORED);
  await openPage(screen, POOLS);
  await expect(modelRow(screen)).toContainText("Tier: broad (decider)");
  await agent.act(OPEN_FORM);
  const form = modelForm(screen);
  await expect(form).toBeVisible();
  await agent.act("In the Edit pi/model-a form, click Scores to show the score fields");
  await expect(form.getByLabel("code-review")).toHaveValue("0.5");
  await agent.act("In the Edit pi/model-a form, set code-review to {score} and click Save", {
    params: { score: "1.2" },
  });
  await expect(form.getByLabel("code-review")).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByText("Use a number from 0 to 1.")).toBeVisible();
  await openPage(screen, POOLS);
  await expect(modelRow(screen)).toBeVisible();
  await agent.act("Click Scores below pi/model-a to show its scores");
  await expect(scoresOf(screen)).toContainText("code-review 0.5 (decider)");
});

test("Worker model validation / Invalid model limit is refused", async ({ agent, screen }) => {
  await seedPools(screen, PI);
  await openPage(screen, POOLS);
  const row = modelRow(screen);
  await expect(row).toContainText("Limit: not set");
  await agent.act(OPEN_FORM);
  const form = modelForm(screen);
  await expect(form).toBeVisible();
  await agent.act("In the Edit pi/model-a form, set Session limit to {limit} and click Save", {
    params: { limit: "0" },
  });
  await expect(form.getByLabel("Session limit")).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByText("Use a whole number of at least 1.")).toBeVisible();
  await openPage(screen, POOLS);
  await expect(row).toContainText("Limit: not set");
});
