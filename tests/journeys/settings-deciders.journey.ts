import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedPools } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";
import { remoteName } from "../e2e/support/tracking.ts";

const DECIDERS = "/settings/deciders";
const REVIEWER = "Prefer another model for reviews";

const entry = (id: string) => ({
  id,
  url: "https://decider.example.com/v1",
  model: "jev-latest",
  keyEnv: "TYPESAFE_API_KEY",
  timeoutMs: 1500,
});

const ADD =
  "Open Add a decider, set Id to {id}, set URL to {url}, set Model to {model}, set Key variable to {keyEnv}, set Timeout (ms) to {timeout} and click Add decider";

/** The entries in their order, then the `rules` row. */
const rows = (screen: WebScreen) =>
  screen.locator('section[aria-labelledby="deciders-title"] ol > li');
const row = (screen: WebScreen, id: string) => screen.locator(`li[aria-label="${id}"]`);

async function expectOrder(screen: WebScreen, ids: readonly string[]): Promise<void> {
  await expect(rows(screen)).toHaveText([
    ...ids.map((id) => new RegExp(`^${id}\\b`)),
    /^rules — last fallback$/,
  ]);
}

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

test("Decider entries / Rules row is fixed", async ({ screen }) => {
  await openPage(screen, DECIDERS);
  await expect(row(screen, "rules")).toBeVisible();
  await expectOrder(screen, []);
  await expect(screen.locator('li[aria-label="rules"] :is(button, input, select, a)')).toHaveCount(
    0,
  );
});

test("Decider entries / Adding a decider", async ({ agent, screen }) => {
  await openPage(screen, DECIDERS);
  await expectOrder(screen, []);
  await agent.act(ADD, {
    params: {
      id: "jev",
      url: "https://api.typesafe.ai/v1/systemone",
      model: "jev-latest",
      keyEnv: "TYPESAFE_API_KEY",
      timeout: "1500",
    },
  });
  await expect(row(screen, "jev")).toBeVisible();
  await openPage(screen, DECIDERS);
  await expectOrder(screen, ["jev"]);
  const jev = row(screen, "jev");
  await expect(jev.getByText("On", { exact: true })).toBeVisible();
  await expect(
    jev.getByText("https://api.typesafe.ai/v1/systemone", { exact: true }),
  ).toBeVisible();
  await expect(jev.getByText("Model jev-latest", { exact: true })).toBeVisible();
  await expect(jev.getByText("Key variable TYPESAFE_API_KEY", { exact: true })).toBeVisible();
  await expect(jev.getByText("Timeout 1500 ms", { exact: true })).toBeVisible();
});

test("Decider entries / Plain HTTP decider is refused", async ({ agent, screen }) => {
  await openPage(screen, DECIDERS);
  await expectOrder(screen, []);
  await agent.act(ADD, {
    params: {
      id: "jev",
      url: "http://decider.example.com/v1",
      model: "jev-latest",
      keyEnv: "TYPESAFE_API_KEY",
      timeout: "1500",
    },
  });
  const form = screen.getByRole("form", "Add a decider");
  await expect(form.getByText("must be HTTPS or a loopback address")).toBeVisible();
  await expect(form.getByLabel("URL")).toHaveAttribute("aria-invalid", "true");
  await openPage(screen, DECIDERS);
  await expectOrder(screen, []);
});

test("Decider entries / Editing a decider", async ({ agent, screen }) => {
  await seedPools(screen, { deciders: [entry("jev")] });
  await openPage(screen, DECIDERS);
  await expect(row(screen, "jev").getByText("Timeout 1500 ms", { exact: true })).toBeVisible();
  await agent.act("Click the Edit jev button");
  await expect(screen.getByRole("form", "Edit jev")).toBeVisible();
  await agent.act("In the Edit jev form, set Timeout (ms) to {timeout} and click Save", {
    params: { timeout: "3000" },
  });
  await expect(row(screen, "jev").getByText("Timeout 3000 ms", { exact: true })).toBeVisible();
  await openPage(screen, DECIDERS);
  await expect(row(screen, "jev").getByText("Timeout 3000 ms", { exact: true })).toBeVisible();
});

test("Decider entries / Moving a decider up", async ({ screen }) => {
  await seedPools(screen, { deciders: [entry("a"), entry("b")] });
  await openPage(screen, DECIDERS);
  await expectOrder(screen, ["a", "b"]);
  await screen.getByRole("button", "Move up b").tap();
  await expectOrder(screen, ["b", "a"]);
  await openPage(screen, DECIDERS);
  await expectOrder(screen, ["b", "a"]);
});

test("Decider entries / Turning a decider off", async ({ agent, screen }) => {
  await seedPools(screen, { deciders: [entry("jev"), entry("spare")] });
  await openPage(screen, DECIDERS);
  const jev = row(screen, "jev");
  await expect(jev.getByText("On", { exact: true })).toBeVisible();
  await agent.act("Click the Turn off jev button");
  await expect(jev.getByText("Off", { exact: true })).toBeVisible();
  await openPage(screen, DECIDERS);
  await expect(jev.getByText("Off", { exact: true })).toBeVisible();
  await expectOrder(screen, ["jev", "spare"]);
});

test("Decider entries / Removing a decider", async ({ agent, screen }) => {
  await seedPools(screen, { deciders: [entry("jev")] });
  await openPage(screen, DECIDERS);
  await expectOrder(screen, ["jev"]);
  await agent.act("Click the Remove jev button");
  await expectOrder(screen, []);
  await openPage(screen, DECIDERS);
  await expectOrder(screen, []);
});

test("Decider strategy / Setting the strategy", async ({ agent, context, screen }) => {
  await openPage(screen, DECIDERS);
  const strategy = screen.getByLabel("Strategy");
  await expect(strategy).toHaveValue("ordered");
  const answered = context.waitForResponse((r) => remoteName(r.url) === "setDeciderStrategy");
  await agent.act("Select {strategy} as Strategy and click the Save button below it", {
    params: { strategy: "round-robin" },
  });
  expect((await answered).status).toBe(200);
  await expect(strategy).toHaveValue("round-robin");
  await openPage(screen, DECIDERS);
  await expect(strategy).toHaveValue("round-robin");
});

test("Reviewer independence / Turning reviewer independence on", async ({ agent, screen }) => {
  await openPage(screen, DECIDERS);
  const reviewer = screen.getByRole("switch", REVIEWER);
  await expect(reviewer).toHaveAttribute("aria-checked", "false");
  await agent.act("Click the Prefer another model for reviews switch");
  await expect(reviewer).toHaveAttribute("aria-checked", "true");
  await openPage(screen, DECIDERS);
  await expect(reviewer).toHaveAttribute("aria-checked", "true");
});
