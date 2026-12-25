import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedPools } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

const POOLS = "/settings/pools";

/** One checked runtime `pi`, which offers `model-a` and `model-b`. */
const PI = { runtimes: [{ id: "pi", command: "pi-acp" }] };

/** `model-a` of `pi`, enabled and with a tier, so it is usable. */
const USABLE_MODEL_A = {
  agentId: "pi",
  modelId: "model-a",
  enabled: true,
  scoring: { tier: "broad" },
} as const;

const ADD_CUSTOM =
  "In the Add a runtime form, choose Custom as Runtime, set Id to {id}, set Command to {command} and click Add runtime";

const runtimeRow = (screen: WebScreen, id: string) => screen.locator(`li[aria-label="${id}"]`);
const commandOf = (screen: WebScreen, id: string) => screen.locator(`li[aria-label="${id}"] code`);
const modelRow = (screen: WebScreen, model: string) =>
  screen.locator(`li[aria-label="pi/${model}"]`);

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

test("Pools page / Sections of the Pools page", async ({ agent, screen }) => {
  await openPage(screen, "/settings");
  await expect(screen.getByRole("navigation", "Settings sections")).toBeVisible();
  await agent.act("Click Pools in the settings navigation");
  await expect(screen).toHaveURL(POOLS);
  await expect(screen.getByRole("heading", { level: 2 })).toHaveText([
    "Agent runtimes",
    "Orchestrator models",
    "Worker models",
  ]);
});

test("Pools page / Add project leads to the Pools page", async ({ agent, screen }) => {
  await openPage(screen, "/projects/new");
  await expect(screen.getByRole("link", "Add one in Settings → Pools")).toBeVisible();
  await agent.act("Click the link Add one in Settings → Pools");
  await expect(screen).toHaveURL(POOLS);
  await expect(screen.getByRole("heading", "Agent runtimes")).toBeVisible();
});

test("Runtime list / Adding a known runtime", async ({ agent, screen }) => {
  await openPage(screen, POOLS);
  await expect(screen.getByText("No runtimes yet.")).toBeVisible();
  await agent.act("In the Add a runtime form, choose {runtime} as Runtime and click Add runtime", {
    params: { runtime: "pi (pi-acp)" },
  });
  const row = runtimeRow(screen, "pi");
  await expect(commandOf(screen, "pi")).toHaveText("pi-acp");
  await openPage(screen, POOLS);
  await expect(commandOf(screen, "pi")).toHaveText("pi-acp");
  await expect(row.getByText("Limit: 1", { exact: true })).toBeVisible();
  await expect(row.getByText("On", { exact: true })).toBeVisible();
});

test("Runtime list / Adding a custom runtime", async ({ agent, screen }) => {
  await openPage(screen, POOLS);
  await expect(screen.getByText("No runtimes yet.")).toBeVisible();
  await agent.act(
    "In the Add a runtime form, choose Custom as Runtime, set Id to {id}, set Command to {command}, set Arguments to {argument}, set Session limit to {limit} and click Add runtime",
    { params: { id: "goose", command: "goose", argument: "acp", limit: "2" } },
  );
  const row = runtimeRow(screen, "goose");
  await expect(commandOf(screen, "goose")).toHaveText("goose acp");
  await openPage(screen, POOLS);
  await expect(commandOf(screen, "goose")).toHaveText("goose acp");
  await expect(row.getByText("Limit: 2", { exact: true })).toBeVisible();
});

test("Runtime list / Runtime already added", async ({ agent, screen }) => {
  await seedPools(screen, PI);
  await openPage(screen, POOLS);
  await expect(runtimeRow(screen, "pi")).toBeVisible();
  await agent.act("In the Add a runtime form, choose {runtime} as Runtime and click Add runtime", {
    params: { runtime: "pi (pi-acp)" },
  });
  const form = screen.getByRole("form", "Add a runtime");
  await expect(form.getByText("pi is already added.")).toBeVisible();
  await expect(form.getByLabel("Runtime")).toHaveAttribute("aria-invalid", "true");
  await expect(runtimeRow(screen, "pi")).toHaveCount(1);
  await openPage(screen, POOLS);
  await expect(runtimeRow(screen, "pi")).toHaveCount(1);
});

test("Runtime check / Added runtime is checked", async ({ agent, screen }) => {
  await openPage(screen, POOLS);
  await expect(screen.getByText("No runtimes yet.")).toBeVisible();
  await agent.act("In the Add a runtime form, choose {runtime} as Runtime and click Add runtime", {
    params: { runtime: "pi (pi-acp)" },
  });
  await expect(runtimeRow(screen, "pi")).toContainText("ok · 2 models");
  await expect(screen.getByRole("list", "Models of pi").getByRole("listitem")).toHaveCount(2);
  await expect(modelRow(screen, "model-a")).toBeVisible();
  await expect(modelRow(screen, "model-b")).toBeVisible();
});

test("Runtime check / Runtime that cannot start", async ({ agent, screen }) => {
  await openPage(screen, POOLS);
  await expect(screen.getByText("No runtimes yet.")).toBeVisible();
  await agent.act(ADD_CUSTOM, { params: { id: "broken", command: "broken-acp" } });
  const row = runtimeRow(screen, "broken");
  await expect(row).toContainText("start-failed: cannot start broken-acp");
  await openPage(screen, POOLS);
  await expect(row).toContainText("start-failed: cannot start broken-acp");
});

test("Runtime check / Too old pi is reported by the check", async ({ agent, screen }) => {
  await openPage(screen, POOLS);
  await expect(screen.getByText("No runtimes yet.")).toBeVisible();
  await agent.act(ADD_CUSTOM, { params: { id: "old-pi", command: "old-pi-acp" } });
  const row = runtimeRow(screen, "old-pi");
  await expect(row).toContainText("protocol-error");
  await expect(row).toContainText("pi-acp needs pi >= 1.0.4");
  await expect(row).toContainText("npm install -g @earendil-works/pi-coding-agent");
});

test("Runtime check / Checking again", async ({ agent, screen }) => {
  await seedPools(screen, { runtimes: [{ id: "flaky", command: "flaky-acp", checks: 1 }] });
  await openPage(screen, POOLS);
  const row = runtimeRow(screen, "flaky");
  await expect(row).toContainText("start-failed");
  await agent.act("Click the Check flaky button");
  await expect(row).toContainText("ok · 2 models");
});

test("Runtime settings / Editing a runtime limit", async ({ agent, screen }) => {
  await seedPools(screen, PI);
  await openPage(screen, POOLS);
  const row = runtimeRow(screen, "pi");
  await expect(row.getByText("Limit: 1", { exact: true })).toBeVisible();
  await agent.act("Click Edit pi below the pi runtime to open its form");
  await expect(screen.getByRole("form", "Edit pi")).toBeVisible();
  await agent.act(
    "In the Edit pi form, set Session limit to {limit} and click the Save pi button",
    {
      params: { limit: "6" },
    },
  );
  await expect(row.getByText("Limit: 6", { exact: true })).toBeVisible();
  await openPage(screen, POOLS);
  await expect(row.getByText("Limit: 6", { exact: true })).toBeVisible();
});

test("Runtime settings / Invalid runtime limit is refused", async ({ agent, screen }) => {
  await seedPools(screen, PI);
  await openPage(screen, POOLS);
  const row = runtimeRow(screen, "pi");
  await expect(row.getByText("Limit: 1", { exact: true })).toBeVisible();
  await agent.act("Click Edit pi below the pi runtime to open its form");
  const form = screen.getByRole("form", "Edit pi");
  await expect(form).toBeVisible();
  await agent.act(
    "In the Edit pi form, set Session limit to {limit} and click the Save pi button",
    {
      params: { limit: "0" },
    },
  );
  await expect(form.getByText("Use a whole number of at least 1.")).toBeVisible();
  await expect(form.getByLabel("Session limit")).toHaveAttribute("aria-invalid", "true");
  await openPage(screen, POOLS);
  await expect(row.getByText("Limit: 1", { exact: true })).toBeVisible();
});

test("Runtime settings / Changed command is checked again", async ({ agent, screen }) => {
  await seedPools(screen, { runtimes: [{ id: "pi", command: "broken-acp" }] });
  await openPage(screen, POOLS);
  const row = runtimeRow(screen, "pi");
  await expect(row).toContainText("start-failed");
  await agent.act("Click Edit pi below the pi runtime to open its form");
  await expect(screen.getByRole("form", "Edit pi")).toBeVisible();
  await agent.act("In the Edit pi form, set Command to {command} and click the Save pi button", {
    params: { command: "pi-acp" },
  });
  await expect(row).toContainText("ok · 2 models");
  await openPage(screen, POOLS);
  await expect(commandOf(screen, "pi")).toHaveText("pi-acp");
  await expect(row).toContainText("ok · 2 models");
});

test("Runtime switch / Turning a runtime off", async ({ agent, screen }) => {
  await seedPools(screen, { ...PI, models: [USABLE_MODEL_A] });
  await openPage(screen, POOLS);
  const model = modelRow(screen, "model-a");
  await expect(model.getByRole("status")).toHaveText("Used");
  await agent.act("Click the Turn off pi button");
  await expect(model.getByRole("status")).toHaveText("Not used: runtime off");
  await openPage(screen, POOLS);
  await expect(model.getByRole("status")).toHaveText("Not used: runtime off");
  await expect(model).toContainText("Enabled");
});

test("Runtime switch / Turning a runtime on again", async ({ agent, screen }) => {
  await seedPools(screen, {
    runtimes: [{ id: "pi", command: "pi-acp", off: true }],
    models: [USABLE_MODEL_A],
  });
  await openPage(screen, POOLS);
  const model = modelRow(screen, "model-a");
  await expect(model.getByRole("status")).toHaveText("Not used: runtime off");
  await agent.act("Click the Turn on pi button");
  await expect(model.getByRole("status")).toHaveText("Used");
});
