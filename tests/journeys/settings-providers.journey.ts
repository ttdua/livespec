import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedPools, seedProject } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

const POOLS = "/settings/pools";
const BASE_URL = "https://gw.example.com/v1";
const MOVED_URL = "https://other.example.net/v1";
const QUESTION = "The key of gw would be sent to https://other.example.net.";
const PLAIN = { providers: [{ id: "gw", baseUrl: BASE_URL }] };
const WITH_MODEL = { providers: [{ id: "gw", baseUrl: BASE_URL, models: ["m-1"] }] };
const WITH_KEY = { providers: [{ id: "gw", baseUrl: BASE_URL, key: true }] };
/** pi-ai's anthropic catalog lists the model; the fixture registry has to learn it too. */
const ANTHROPIC = {
  providers: [{ id: "anthropic" }],
  knownModels: ["anthropic/claude-opus-5"],
};

const providerRow = (screen: WebScreen, id: string) => screen.locator(`li[aria-label="${id}"]`);
const poolModels = (screen: WebScreen, id: string) =>
  screen.getByRole("list", `Pool models of ${id}`).getByRole("listitem");

const removeButton = (screen: WebScreen, poolId: string) =>
  screen.getByRole("button", `Remove ${poolId}`, { exact: true });

/** The provider holds `provider/model` as its only pool model. */
async function expectOnlyPoolModel(screen: WebScreen, provider: string, model: string) {
  await expect(poolModels(screen, provider)).toHaveCount(1);
  await expect(removeButton(screen, `${provider}/${model}`)).toBeVisible();
}

const ADD_POOL_MODEL = "In the Add a pool model form, set Model to {model} and click Add to pool";
const MOVE_GW =
  "In the Edit gw form, set Base URL to {url} and click its Save button once. Stop when the form asks what happens to the key: that question is the expected result, do not answer it";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

test("Orchestrator providers / Adding a built-in provider", async ({ agent, screen }) => {
  await openPage(screen, POOLS);
  await expect(screen.getByText("No providers yet.")).toBeVisible();
  await agent.act("Click Add a provider");
  const form = screen.getByRole("form", "Add a provider");
  await expect(form).toBeVisible();
  await agent.act("In the Add a provider form, select {id} as Provider id and click Add provider", {
    params: { id: "anthropic" },
  });
  const row = providerRow(screen, "anthropic");
  await expect(row).toContainText("Built-in");
  await expect(row).toContainText("Key not set");
  await openPage(screen, POOLS);
  await expect(row).toContainText("Key not set");
});

test("Orchestrator providers / Adding a custom provider", async ({ agent, screen }) => {
  await openPage(screen, POOLS);
  await expect(screen.getByText("No providers yet.")).toBeVisible();
  await agent.act("Click Add a provider");
  const form = screen.getByRole("form", "Add a provider");
  await expect(form).toBeVisible();
  await agent.act(
    "In the Add a provider form, select Custom as Kind, set Provider id to {id}, set Name to {name}, set Base URL to {url} and click Add a model",
    { params: { id: "gateway", name: "gateway", url: BASE_URL } },
  );
  await expect(form.getByLabel("Model id")).toBeVisible();
  await agent.act(
    "In the Add a provider form, set Model id to {model}, set Model name to {model}, set Context window to {window}, set Maximum output to {output} and click Add provider",
    { params: { model: "m-1", window: "128000", output: "16384" } },
  );
  const row = providerRow(screen, "gateway");
  await expect(row.getByText(BASE_URL, { exact: true })).toBeVisible();
  await expect(row).toContainText("Key not set");
  await openPage(screen, POOLS);
  await expect(row.getByText(BASE_URL, { exact: true })).toBeVisible();
  await expect(row).toContainText("Key not set");
  await agent.act("Click the Edit gateway button");
  await expect(screen.getByRole("form", "Edit gateway").getByLabel("Model id")).toHaveValue("m-1");
});

test("Orchestrator providers / Invalid provider is refused", async ({ agent, screen }) => {
  await openPage(screen, POOLS);
  await expect(screen.getByText("No providers yet.")).toBeVisible();
  await agent.act("Click Add a provider");
  const form = screen.getByRole("form", "Add a provider");
  await expect(form).toBeVisible();
  await agent.act(
    "In the Add a provider form, select Custom as Kind, set Provider id to {id}, set Name to {name}, set Base URL to {url} and click Add provider",
    { params: { id: "gateway", name: "gateway", url: "gw.example.com" } },
  );
  await expect(form.getByLabel("Base URL")).toHaveAttribute("aria-invalid", "true");
  await expect(form.getByRole("alert")).toHaveText("must be an absolute http or https URL");
  await openPage(screen, POOLS);
  await expect(screen.getByText("No providers yet.")).toBeVisible();
});

test("Orchestrator providers / Removing a provider", async ({ agent, screen }) => {
  await seedPools(screen, PLAIN);
  await openPage(screen, POOLS);
  await expect(providerRow(screen, "gw")).toBeVisible();
  await agent.act("Click the Remove gw button");
  await expect(screen.getByText("Remove gw? Its key is deleted.")).toBeVisible();
  await agent.act("Click the Confirm removing gw button");
  await expect(screen.getByText("No providers yet.")).toBeVisible();
  await openPage(screen, POOLS);
  await expect(screen.getByText("No providers yet.")).toBeVisible();
});

test("Orchestrator providers / Provider in use is not removed", async ({ agent, screen }) => {
  await seedPools(screen, WITH_MODEL);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "gw");
  await expect(row).toBeVisible();
  await agent.act("Click the Remove gw button below the provider gw, not the Remove m-1 button");
  await expect(screen.getByText("Remove gw? Its key is deleted.")).toBeVisible();
  await agent.act("Click the Confirm removing gw button");
  await expect(row).toContainText("Pool models still use this provider: gw/m-1.");
  await openPage(screen, POOLS);
  await expectOnlyPoolModel(screen, "gw", "m-1");
});

test("Provider keys in the settings / Setting a provider key", async ({ agent, screen }) => {
  await seedPools(screen, PLAIN);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "gw");
  await expect(row).toContainText("Key not set");
  await agent.act("Type {key} into the Key of gw field and click the Set key of gw button", {
    params: { key: "made-up-journey-key" },
  });
  await expect(row).toContainText("Key set");
  // The value of a password field cannot be read, so sending it again shows that it is empty.
  await agent.act("Click the Set key of gw button without typing anything");
  await expect(row).toContainText("Enter a key.");
  await openPage(screen, POOLS);
  await expect(row).toContainText("Key set");
});

test("Provider keys in the settings / Clearing a provider key", async ({ agent, screen }) => {
  await seedPools(screen, WITH_KEY);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "gw");
  await expect(row).toContainText("Key set");
  await agent.act("Click the Clear key of gw button");
  await expect(row).toContainText("Key not set");
  await openPage(screen, POOLS);
  await expect(row).toContainText("Key not set");
});

test("Provider keys in the settings / New host asks about the key", async ({ agent, screen }) => {
  await seedPools(screen, WITH_KEY);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "gw");
  await expect(row).toContainText("Key set");
  await agent.act("Click the Edit gw button");
  await expect(screen.getByRole("form", "Edit gw")).toBeVisible();
  await agent.act(MOVE_GW, { params: { url: MOVED_URL } });
  await expect(screen.getByText(QUESTION)).toBeVisible();
  await expect(screen.getByRole("button", "Keep the key and save")).toBeVisible();
  await expect(screen.getByRole("button", "Clear the key and save")).toBeVisible();
  await openPage(screen, POOLS);
  await expect(row.getByText(BASE_URL, { exact: true })).toBeVisible();
  await expect(row).toContainText("Key set");
});

test("Provider keys in the settings / Clearing the key before the host changes", async ({
  agent,
  screen,
}) => {
  await seedPools(screen, WITH_KEY);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "gw");
  await expect(row).toContainText("Key set");
  await agent.act("Click the Edit gw button");
  await expect(screen.getByRole("form", "Edit gw")).toBeVisible();
  await agent.act(MOVE_GW, { params: { url: MOVED_URL } });
  await expect(screen.getByText(QUESTION)).toBeVisible();
  await agent.act("Click Clear the key and save");
  await expect(row.getByText(MOVED_URL, { exact: true })).toBeVisible();
  await expect(row).toContainText("Key not set");
  await openPage(screen, POOLS);
  await expect(row.getByText(MOVED_URL, { exact: true })).toBeVisible();
  await expect(row).toContainText("Key not set");
});

test("Orchestrator pool models / Adding a pool model", async ({ agent, screen }) => {
  await seedPools(screen, ANTHROPIC);
  await openPage(screen, POOLS);
  await expect(providerRow(screen, "anthropic")).toBeVisible();
  await agent.act(
    "In the Add a pool model form, set Model to {model}, set Notes to {notes} and click Add to pool",
    { params: { model: "anthropic/claude-opus-5", notes: "default" } },
  );
  await expectOnlyPoolModel(screen, "anthropic", "claude-opus-5");
  await openPage(screen, POOLS);
  await expectOnlyPoolModel(screen, "anthropic", "claude-opus-5");
  const item = poolModels(screen, "anthropic");
  await expect(item.getByText("claude-opus-5", { exact: true })).toBeVisible();
  await expect(item.getByText("default", { exact: true })).toBeVisible();
});

test("Orchestrator pool models / Unknown pool model is refused", async ({ agent, screen }) => {
  await seedPools(screen, ANTHROPIC);
  await openPage(screen, POOLS);
  await expect(providerRow(screen, "anthropic")).toBeVisible();
  await agent.act(ADD_POOL_MODEL, { params: { model: "anthropic/nothing-1" } });
  const form = screen.getByRole("form", "Add a pool model");
  await expect(form.getByText("This provider does not serve this model.")).toBeVisible();
  await expect(form.getByLabel("Model")).toHaveAttribute("aria-invalid", "true");
  await openPage(screen, POOLS);
  await expect(providerRow(screen, "anthropic")).toContainText("No pool models yet.");
});

test("Orchestrator pool models / Removing a pool model", async ({ agent, screen }) => {
  await seedPools(screen, WITH_MODEL);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "gw");
  await expectOnlyPoolModel(screen, "gw", "m-1");
  await agent.act("Click the Remove m-1 button");
  await expect(row).toContainText("No pool models yet.");
  await openPage(screen, POOLS);
  await expect(row).toContainText("No pool models yet.");
});

test("Orchestrator pool models / Model used by a project is not removed", async ({
  agent,
  screen,
}) => {
  await seedProject(screen);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "fixture");
  await expectOnlyPoolModel(screen, "fixture", "m-1");
  await agent.act("Click the Remove m-1 button");
  await expect(row).toContainText("Projects still use this model: acme/demo.");
  await openPage(screen, POOLS);
  await expectOnlyPoolModel(screen, "fixture", "m-1");
});

test("Orchestrator pool models / Adding a discovered model", async ({ agent, screen }) => {
  await seedPools(screen, ANTHROPIC);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "anthropic");
  await expect(row).toContainText("No pool models yet.");
  await agent.act("Click the Discover models of anthropic button");
  await expect(
    screen.getByRole("button", "Add to pool anthropic/claude-opus-5", { exact: true }),
  ).toBeVisible();
  await agent.act("Click the button Add to pool anthropic/claude-opus-5 (not claude-opus-5-5)");
  await expectOnlyPoolModel(screen, "anthropic", "claude-opus-5");
  await openPage(screen, POOLS);
  await expectOnlyPoolModel(screen, "anthropic", "claude-opus-5");
  await expect(removeButton(screen, "anthropic/claude-opus-5-5")).toHaveCount(0);
});

test("Orchestrator pool models / Declaring a discovered model", async ({ agent, screen }) => {
  await seedPools(screen, {
    ...WITH_KEY,
    catalog: [{ id: "m-2", name: "Model two", contextWindow: 64000 }],
  });
  await openPage(screen, POOLS);
  await expect(providerRow(screen, "gw")).toBeVisible();
  await agent.act("Click the Discover models of gw button");
  await expect(screen.getByRole("button", "Declare gw/m-2")).toBeVisible();
  await agent.act("Click the Declare gw/m-2 button");
  const form = screen.getByRole("form", "Edit gw");
  await expect(form.getByLabel("Model id")).toHaveValue("m-2");
  await expect(form.getByLabel("Model name")).toHaveValue("Model two");
  await expect(form.getByLabel("Context window")).toHaveValue("64000");
});

test("Orchestrator pool models / Failed discovery is shown", async ({ agent, screen }) => {
  await seedPools(screen, PLAIN);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "gw");
  await expect(row).toContainText("Key not set");
  await agent.act("Click the Discover models of gw button");
  await expect(row).toContainText("Set a key for this provider first.");
});

test("Orchestrator providers / Repeated header is refused", async ({ agent, screen }) => {
  await openPage(screen, POOLS);
  await expect(screen.getByText("No providers yet.")).toBeVisible();
  await agent.act("Click Add a provider");
  const form = screen.getByRole("form", "Add a provider");
  await expect(form).toBeVisible();
  await agent.act(
    "In the Add a provider form, select Custom as Kind, set Provider id to {id}, set Name to {name}, set Base URL to {url} and click Add a header twice",
    { params: { id: "gateway", name: "gateway", url: BASE_URL } },
  );
  const second = form.getByRole("group", "Header 2");
  await expect(second).toBeVisible();
  await agent.act(
    "In the Add a provider form, set Header name of Header 1 to {first}, set Header name of Header 2 to {second}, set both Header value fields to {value} and click Add provider",
    { params: { first: "X-Team", second: "x-team", value: "core" } },
  );
  await expect(second.getByLabel("Header name")).toHaveAttribute("aria-invalid", "true");
  await expect(second.getByRole("alert")).toHaveText("is declared twice");
  await openPage(screen, POOLS);
  await expect(screen.getByText("No providers yet.")).toBeVisible();
});

test("Hidden provider keys / Hidden key is not sent to a new origin", async ({ agent, screen }) => {
  await seedPools(screen, WITH_KEY);
  await openPage(screen, POOLS);
  const row = providerRow(screen, "gw");
  await expect(row).toContainText("Key set");
  await agent.act("Click the Edit gw button");
  const form = screen.getByRole("form", "Edit gw");
  await expect(form).toBeVisible();
  await agent.act("In the Edit gw form, set Authentication to {auth} and click its Save button", {
    params: { auth: "none" },
  });
  await expect(form).toHaveCount(0);
  await expect(row).toContainText("No key needed");
  await openPage(screen, POOLS);
  await expect(row).toContainText("No key needed");
  await agent.act("Click the Edit gw button");
  await expect(form).toBeVisible();
  await agent.act(
    "In the Edit gw form, set Base URL to {url}, set Authentication to {auth} and click its Save button",
    { params: { url: MOVED_URL, auth: "api-key" } },
  );
  await expect(row.getByText(MOVED_URL, { exact: true })).toBeVisible();
  await expect(row).toContainText("Key not set");
  await openPage(screen, POOLS);
  await expect(row.getByText(MOVED_URL, { exact: true })).toBeVisible();
  await expect(row).toContainText("Key not set");
});
