import { beforeEach, test, type WebContext, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenLoaded } from "../../e2e/pending.ts";
import { openLoaded, remoteRequestsOf } from "./support/loaded-screen.ts";
import { scorePoolModel, seedPools } from "./support/pools-seed.ts";
import { callRemote } from "./support/remote-bridge.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { settingsCalls } from "./support/settings-seed.ts";
import { measureRequests } from "./support/tracking.ts";

const WORKER_POOL_REMOTE = "/src/lib/features/settings/remote/worker-pool.remote.ts";
const EDIT_RUNTIME = /\/_app\/remote\/[^/]+\/editRuntime(?![A-Za-z])/;
const LIVE_STREAMS = /\/_app\/remote\/[^/]+\/(getPoolsVersions|getAppSettingsVersion)(?![A-Za-z])/;
const REVIEWER = "Prefer another model for reviews";
const SWITCH_REVIEWER = "Click the Prefer another model for reviews switch";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const numbers = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

const provider = (id: string) => ({ id, baseUrl: `https://${id}.example.com/v1`, models: ["m-1"] });

const decider = (id: string) => ({
  id,
  url: "https://decider.example.com/v1",
  model: "jev-latest",
  keyEnv: "TYPESAFE_API_KEY",
  timeoutMs: 1500,
});

/** One checked runtime `pi`, which offers `model-a` and `model-b`. */
const PI = { runtimes: [{ id: "pi", command: "pi-acp" }] };

const modelRow = (screen: WebScreen) => screen.locator('li[aria-label="pi/model-a"]');
const modelForm = (screen: WebScreen) => screen.getByRole("form", "Edit pi/model-a");

/** The remote requests each page sends on a load, sorted. */
const PAGE_REQUESTS = {
  "/settings/pools": ["getOrchestratorProviders", "getPoolsVersions", "getWorkerPool"],
  "/settings/deciders": ["getAppSettings", "getAppSettingsVersion", "getDeciders"],
};

test("Pools requests do not grow with rows", async ({ launch, screen }) => {
  const measure = async (path: keyof typeof PAGE_REQUESTS, rows: 1 | 5) => {
    await resetFixture(screen);
    await seedPools(screen, {
      runtimes: numbers(rows).map((n) => ({
        id: `rt-${n}`,
        command: "pi-acp",
        extraModels: rows === 1 ? 0 : 2,
      })),
      providers: numbers(rows).map((n) => provider(`gw-${n}`)),
      deciders: numbers(rows).map((n) => decider(`dec-${n}`)),
    });
    let names: string[] = [];
    const counted = await measureRequests(launch, screen, {
      path,
      named: (sent) => {
        names = sent;
      },
      ready: async (page) => {
        if (path === "/settings/deciders") {
          await expect(page.locator('li[aria-label^="dec-"]')).toHaveCount(rows);
          await expect(page.getByRole("switch", REVIEWER)).toBeVisible();
          return;
        }
        await expect(page.locator('li[aria-label^="gw-"]')).toHaveCount(rows);
        await expect(page.locator('li[aria-label^="rt-"][aria-label*="/"]')).toHaveCount(
          rows === 1 ? 2 : 20,
        );
      },
      serviceCalls: settingsCalls,
    });
    return { ...counted, names };
  };
  for (const path of ["/settings/pools", "/settings/deciders"] as const) {
    const one = await measure(path, 1);
    const five = await measure(path, 5);
    expect(one.names, path).toEqual(PAGE_REQUESTS[path]);
    expect(one.serviceCalls, path).toBeGreaterThan(0);
    expect(five, path).toEqual(one);
  }
});

/** The stamp of the worker side the live query of the page on `screen` holds now. */
async function liveWorkerStamp(screen: WebScreen): Promise<unknown> {
  const versions = await callRemote(screen, WORKER_POOL_REMOTE, "getPoolsVersions");
  return Reflect.get(Object(versions), "worker");
}

/**
 * Holds the answer to `editRuntime` until `release`; `held` resolves once the server has handled the
 * request.
 */
async function holdEditRuntime(context: WebContext) {
  const held = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  await context.route(EDIT_RUNTIME, async (route) => {
    const response = await route.fetch();
    held.resolve();
    await released.promise;
    await route.fulfill({
      status: response.status,
      headers: { ...response.headers },
      body: await response.body(),
    });
  });
  return { held: held.promise, release: () => released.resolve() };
}

test("Own edit makes one request on the Pools page", async ({ agent, context, screen }) => {
  await seedPools(screen, { ...PI, providers: [provider("gw")] });
  await openLoaded(context, screen, "/settings/pools", ["getPoolsVersions"]);
  await whenLoaded(screen);
  const runtime = screen.locator('li[aria-label="pi"]');
  await expect(runtime).toContainText("Limit: 1");
  await agent.act("Click Edit pi below the pi runtime to open its form");
  const edit = screen.getByRole("form", "Edit pi");
  await expect(edit.getByLabel("Session limit")).toHaveValue("1");

  const before = await liveWorkerStamp(screen);
  expect(typeof before).toBe("string");
  const answer = await holdEditRuntime(context);
  // The page has the new live version while the form is still without its answer.
  const releaseAfterLiveVersion = async () => {
    await answer.held;
    await expect.poll(() => liveWorkerStamp(screen)).not.toBe(before);
    answer.release();
  };
  let limit: string[];
  try {
    limit = await remoteRequestsOf(
      context,
      () =>
        Promise.all([
          agent.act(
            "In the Edit pi form, set Session limit to {limit} and click the Save pi button",
            {
              params: { limit: "6" },
            },
          ),
          releaseAfterLiveVersion(),
        ]),
      () => expect(runtime).toContainText("Limit: 6"),
    );
  } finally {
    answer.release();
  }
  expect(limit, "save a runtime limit").toEqual(["editRuntime"]);

  await agent.act("Click the Edit gw button of the gw provider");
  const providerForm = screen.getByRole("form", "Edit gw");
  await expect(providerForm.getByLabel("Name", { exact: true })).toHaveValue("gw");
  const saved = await remoteRequestsOf(
    context,
    () =>
      agent.act("In the Edit gw provider form, set Name to {name} and click its Save button", {
        params: { name: "Gateway two" },
      }),
    () => expect(screen.locator('li[aria-label="gw"]')).toContainText("Gateway two"),
  );
  expect(saved, "save a provider").toEqual(["saveOrchestratorProvider"]);
});

test("Own edit makes one request on the Deciders page", async ({ agent, context, screen }) => {
  await seedPools(screen, { deciders: [decider("jev")] });
  await openLoaded(context, screen, "/settings/deciders", ["getAppSettingsVersion"]);
  await whenLoaded(screen);
  const reviewer = screen.getByRole("switch", REVIEWER);
  await expect(reviewer).toHaveAttribute("aria-checked", "false");

  for (const on of ["true", "false"]) {
    const switched = await remoteRequestsOf(
      context,
      () => agent.act(SWITCH_REVIEWER),
      async () => {
        await expect(reviewer).toHaveAttribute("aria-checked", on);
        await expect(reviewer).toBeEnabled();
      },
    );
    expect(switched, `reviewer independence ${on}`).toEqual(["saveReviewerIndependence"]);
  }

  await agent.act("Click the Edit jev button");
  const edit = screen.getByRole("form", "Edit jev");
  await expect(edit.getByLabel("Timeout (ms)")).toHaveValue("1500");
  const row = screen.locator('li[aria-label="jev"]');
  const saved = await remoteRequestsOf(
    context,
    () =>
      agent.act("In the Edit jev form, set Timeout (ms) to {timeout} and click Save", {
        params: { timeout: "3000" },
      }),
    () => expect(row).toContainText("Timeout 3000 ms"),
  );
  expect(saved, "save a decider").toEqual(["saveDecider"]);
});

test("Decider scoring appears live", async ({ context, launch, screen }) => {
  await seedPools(screen, { ...PI, providers: [provider("gw")] });
  await openLoaded(context, screen, "/settings/pools", ["getPoolsVersions"]);
  await whenLoaded(screen);
  await expect(modelRow(screen)).toContainText("Tier: not set");
  const other = await launch({ name: "other" });

  const requests = await remoteRequestsOf(
    context,
    () => scorePoolModel(other.screen, { agentId: "pi", modelId: "model-a", tier: "broad" }),
    () => expect(modelRow(screen)).toContainText("Tier: broad (decider)"),
  );
  // The worker side is read again, the providers are not.
  expect(requests).toEqual(["getWorkerPool"]);
});

test("Decider does not override a user score", async ({ agent, context, launch, screen }) => {
  await seedPools(screen, {
    ...PI,
    models: [{ agentId: "pi", modelId: "model-a", scoring: { tier: "broad" } }],
  });
  await openLoaded(context, screen, "/settings/pools", ["getPoolsVersions"]);
  await whenLoaded(screen);
  await expect(modelRow(screen)).toContainText("Tier: broad (decider)");
  await agent.act("Click the Edit pi/model-a button");
  await expect(modelForm(screen)).toBeVisible();
  await agent.act("In the Edit pi/model-a form, click Scores to show the score fields");
  await expect(modelForm(screen).getByLabel("backend")).toHaveValue("0.5");
  await agent.act("In the Edit pi/model-a form, set backend to {score} and click Save", {
    params: { score: "0.9" },
  });
  await expect(modelForm(screen)).toHaveCount(0);
  await agent.act("Click Scores below pi/model-a to show its scores");
  await expect(modelRow(screen).getByText("0.9 (user)")).toBeVisible();

  const other = await launch({ name: "other" });
  await scorePoolModel(other.screen, {
    agentId: "pi",
    modelId: "model-a",
    tier: "deep",
    backend: 0.3,
  });
  // The new tier shows that the page holds the pool from after the scoring.
  await expect(modelRow(screen)).toContainText("Tier: deep (decider)");
  await expect(modelRow(screen).getByText("0.9 (user)")).toBeVisible();
  await expect(modelRow(screen).getByText(/^0\.3 /)).toHaveCount(0);
});

test("Refused model edit refreshes the list", async ({ agent, context, launch, screen }) => {
  await seedPools(screen, PI);
  // Without the live streams, only the answer to the form can empty the list.
  const released = Promise.withResolvers<void>();
  await context.route(LIVE_STREAMS, async (route) => {
    await released.promise;
    await route.abort();
  });
  try {
    await openLoaded(context, screen, "/settings/pools", ["getPoolsVersions"]);
    await whenLoaded(screen);
    await expect(modelRow(screen)).toBeVisible();
    await agent.act("Click the Edit pi/model-a button");
    await expect(modelForm(screen)).toBeVisible();
    const other = await launch({ name: "other" });
    await resetFixture(other.screen);
    await expect(modelRow(screen)).toBeVisible();

    const requests = await remoteRequestsOf(
      context,
      () =>
        agent.act("In the Edit pi/model-a form, set Session limit to {limit} and click Save", {
          params: { limit: "3" },
        }),
      async () => {
        await expect(modelForm(screen).getByRole("alert")).toHaveText(
          "This model no longer exists.",
        );
        await expect(modelRow(screen)).toHaveCount(0);
        await expect(screen.getByText("Add a runtime to list its models.")).toBeVisible();
      },
    );
    expect(requests).toEqual(["saveWorkerModel"]);
    await expect(modelForm(screen).getByLabel("Session limit")).toHaveValue("3");
  } finally {
    released.resolve();
  }
});

test("Refused decider edit keeps the typed values", async ({ agent, context, launch, screen }) => {
  await seedPools(screen, { deciders: [decider("jev"), decider("spare")] });
  await openLoaded(context, screen, "/settings/deciders", ["getAppSettingsVersion"]);
  await whenLoaded(screen);
  await agent.act("Click the Edit jev button");
  const edit = screen.getByRole("form", "Edit jev");
  const timeout = edit.getByLabel("Timeout (ms)");
  await expect(timeout).toHaveValue("1500");
  await agent.act("In the Edit jev form, set Timeout (ms) to {timeout}", {
    params: { timeout: "3000" },
  });
  await expect(timeout).toHaveValue("3000");

  const other = await launch({ name: "other" });
  await openLoaded(other, other.screen, "/settings/deciders", ["getAppSettingsVersion"]);
  await whenLoaded(other.screen);
  await other.agent.act("Click the Remove jev button");
  await expect(other.screen.locator('li[aria-label="jev"]')).toHaveCount(0);
  const row = screen.locator('li[aria-label="jev"]');
  await expect(row).toBeVisible();

  const requests = await remoteRequestsOf(
    context,
    () => agent.act("In the Edit jev form, click Save"),
    async () => {
      await expect(edit.getByRole("alert")).toHaveText("This decider no longer exists.");
      await expect(row).toHaveCount(0);
      await expect(screen.locator('li[aria-label="spare"]')).toBeVisible();
    },
  );
  expect(requests).toEqual(["saveDecider"]);
  await expect(timeout).toHaveValue("3000");
});

test("Rescoring does not turn into a user value", async ({ agent, context, launch, screen }) => {
  await seedPools(screen, {
    ...PI,
    models: [{ agentId: "pi", modelId: "model-a", scoring: { tier: "broad" } }],
  });
  await openLoaded(context, screen, "/settings/pools", ["getPoolsVersions"]);
  await whenLoaded(screen);
  await expect(modelRow(screen)).toContainText("Tier: broad (decider)");
  const other = await launch({ name: "other" });
  const rescore = async (tier: "basic" | "deep") => {
    await scorePoolModel(other.screen, { agentId: "pi", modelId: "model-a", tier });
    await expect(modelRow(screen)).toContainText(`Tier: ${tier} (decider)`);
  };
  const open = async (tier: "basic" | "broad" | "deep") => {
    await agent.act("Click the Edit pi/model-a button");
    await expect(modelForm(screen).getByLabel("Tier", { exact: true })).toHaveValue(tier);
  };
  const saveLimit = async (limit: string) => {
    await agent.act("In the Edit pi/model-a form, set Session limit to {limit} and click Save", {
      params: { limit },
    });
    await expect(modelForm(screen)).toHaveCount(0);
    await expect(modelRow(screen)).toContainText(`Limit: ${limit}`);
  };

  // A form opened again after a rescoring starts from the new values.
  await open("broad");
  await saveLimit("3");
  await rescore("deep");
  await open("deep");
  await saveLimit("4");
  await expect(modelRow(screen)).toContainText("Tier: deep (decider)");

  // A form that was open during a rescoring leaves the new tier alone.
  await open("deep");
  await rescore("basic");
  await saveLimit("5");
  await expect(modelRow(screen)).toContainText("Tier: basic (decider)");
});

test("A save of a closed runtime form keeps the reopened one", async ({
  agent,
  context,
  screen,
}) => {
  await seedPools(screen, PI);
  // Without the live streams, only the answer to the save can bring the list up to date.
  const live = Promise.withResolvers<void>();
  await context.route(LIVE_STREAMS, async (route) => {
    await live.promise;
    await route.abort();
  });
  await openLoaded(context, screen, "/settings/pools", ["getPoolsVersions"]);
  await whenLoaded(screen);
  const runtime = screen.locator('li[aria-label="pi"]');
  const edit = screen.getByRole("form", "Edit pi");
  const limit = edit.getByLabel("Session limit");
  await expect(runtime).toContainText("Limit: 1");
  await agent.act("Click Edit pi below the pi runtime to open its form");
  await expect(limit).toHaveValue("1");

  const answer = await holdEditRuntime(context);
  try {
    await agent.act("In the Edit pi form, set Session limit to {limit} and click Save pi", {
      params: { limit: "6" },
    });
    await expect(edit.getByRole("button", "Save pi")).toBeDisabled();
    await answer.held;
    await agent.act("Click Edit pi to close its form");
    await expect(edit).toHaveCount(0);
    await agent.act("Click Edit pi once; any value the form then shows is correct");
    await expect(limit).toHaveValue("1");
    await agent.act("In the Edit pi form, type {limit} into Session limit, without saving", {
      params: { limit: "9" },
    });
    await expect(limit).toHaveValue("9");
    answer.release();
    await expect(runtime).toContainText("Limit: 6");
    await expect(limit).toHaveValue("9");
  } finally {
    answer.release();
    live.resolve();
  }
});
