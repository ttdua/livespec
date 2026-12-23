import { expect, test, type Browser, type Page } from "@playwright/test";
import { chipMarkup, remoteName } from "./support/chat.ts";
import {
  chatPost,
  driveSession,
  resetFixture,
  seedChat,
  seedTimeline,
  shapingOpenRequest,
  timelineCalls,
} from "./support/fixture.ts";
import { openAnswered, openLoaded } from "./support/loaded-page.ts";
import { untilQuiet } from "./support/request-count.ts";
import { dialogGroup, timelineList, topDialog } from "./support/timeline.ts";

/** The reference batch and the forge batch: at most one of each on top of the fixed requests. */
const BATCHES = ["resolveRef", "resolveForgeItem"];

type Measured = { fixed: string[]; batches: Record<string, number>; reads: number };

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

/** Splits the fixed requests from the number of requests of each batch. */
function measured(names: readonly string[], reads: number): Measured {
  const count = (batch: string) => names.filter((n) => n === batch).length;
  return {
    fixed: names.filter((n) => !BATCHES.includes(n)).toSorted(),
    batches: Object.fromEntries(BATCHES.map((batch) => [batch, count(batch)])),
    reads,
  };
}

function expectOneBatchEach({ batches }: Measured): void {
  for (const [batch, count] of Object.entries(batches)) {
    expect(count, batch).toBeLessThanOrEqual(1);
  }
}

/** What must not depend on the size of the data; the batches are bounded on their own. */
const budget = ({ fixed, reads }: Measured) => ({ fixed, reads });

type Opening = Readonly<{
  path: string;
  /** The remote reads that must have answered before `ready` looks at the page. */
  reads: readonly string[];
  /** Resolves once the page shows the content under test. */
  ready: (page: Page) => Promise<void>;
  /** Prepares the page before it is opened. */
  arrange?: (page: Page) => Promise<void>;
}>;

/** Opens the dialog in a fresh context; returns what it asked for once the page is quiet. */
async function measureDialog(
  browser: Browser,
  setup: Page,
  { path, reads, ready, arrange }: Opening,
): Promise<Measured> {
  const before = (await timelineCalls(setup)).reads;
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const names: string[] = [];
    page.on("request", (r) => {
      const name = remoteName(r.url());
      if (name !== undefined) names.push(name);
    });
    await arrange?.(page);
    await openAnswered(page, path, reads);
    await ready(page);
    await untilQuiet(() => names.length);
    return measured(names, (await timelineCalls(setup)).reads - before);
  } finally {
    await context.close();
  }
}

async function changeShown(page: Page): Promise<void> {
  await expect(timelineList(page).getByRole("listitem").first()).toBeVisible();
  await expect(dialogGroup(page, "Sessions")).toBeVisible();
}

/** The worst order of the two reads: Inputs are only asked once the activity has been answered. */
async function inputsAfterActivity(page: Page): Promise<void> {
  const activity = page.waitForResponse((r) => remoteName(r.url()) === "getActivity");
  await page.route(
    (url) => remoteName(url.href) === "getSessionInputs",
    async (route) => {
      await activity;
      await route.continue();
    },
  );
}

const statusLine = (page: Page) => topDialog(page).locator("h2 + p").last();

/** The worst order of a change's two reads: the timeline arrives once the status has rendered. */
async function timelineAfterStatus(page: Page): Promise<void> {
  await page.route(
    (url) => remoteName(url.href) === "getTimeline",
    async (route) => {
      await expect(statusLine(page)).toContainText("ghost");
      await route.continue();
    },
  );
}

const thread = (page: Page) => topDialog(page).getByRole("list", { name: "Thread" });

/** Expands `Define`; returns the fixed requests and service reads this caused. */
async function expandDefine(page: Page, path: string): Promise<Measured> {
  const loaded = await openLoaded(page, path, ["getItem", "getTimeline"]);
  await changeShown(page);
  let seen = 0;
  page.on("request", () => seen++);
  await untilQuiet(() => seen);
  const before = (await timelineCalls(page)).reads;
  const define = timelineList(page).getByRole("button", { name: "Define", exact: true });
  const names = await loaded.remoteRequestsOf(
    () => define.click(),
    () => expect(dialogGroup(page, "Brief")).toBeVisible(),
  );
  // `timelineCalls` is itself a remote request, made outside the counted window.
  return measured(names, (await timelineCalls(page)).reads - before);
}

test("Small and large timeline", async ({ browser, page }) => {
  test.slow();
  const results: { opened: Measured; expanded: Measured }[] = [];
  for (const scenario of ["running", "large"] as const) {
    await resetFixture(page);
    const { ids } = await seedTimeline(page, scenario);
    const path = `/?d=change:${ids["per-ip-cap"]}`;
    const opened = await measureDialog(browser, page, {
      path,
      reads: ["getItem", "getTimeline"],
      ready: changeShown,
    });
    const context = await browser.newContext();
    try {
      results.push({ opened, expanded: await expandDefine(await context.newPage(), path) });
    } finally {
      await context.close();
    }
  }
  const [small, large] = results;
  expect(small?.opened.fixed.length).toBeGreaterThan(0);
  for (const { opened, expanded } of results) {
    expectOneBatchEach(opened);
    expectOneBatchEach(expanded);
    expect(budget(expanded)).toEqual({ fixed: ["getItem"], reads: 1 });
  }
  expect(large && budget(large.opened)).toEqual(small && budget(small.opened));
});

test("Small and large timeline: a Shaping with an outcome, a waiting request and chips", async ({
  browser,
  page,
}) => {
  test.slow();
  const plain = await seedTimeline(page, "shaping");
  const small = await measureDialog(browser, page, {
    path: `/?d=shaping:${plain.ids["Rate limits"]}`,
    reads: ["getItem", "getTimeline", "getThread"],
    ready: async (own) => {
      await expect(thread(own)).toContainText("The survey covers it");
      await expect(timelineList(own).getByRole("listitem").first()).toBeVisible();
    },
  });
  await resetFixture(page);
  const { projectId, ids } = await seedTimeline(page, "shaping-approved");
  const shapingId = ids["Login review"] ?? "";
  const changeId = ids["login-hardening"] ?? "";
  await shapingOpenRequest(page, { projectId, shapingId, changeId });
  const change = chipMarkup("login-hardening", "change", changeId);
  await chatPost(page, {
    projectId,
    author: "orchestrator",
    text: `see ${change} ${chipMarkup("ghost", "change", "gone")} ${chipMarkup("#12", "issue", 12)}`,
    thread: shapingId,
  });
  const large = await measureDialog(browser, page, {
    path: `/?d=shaping:${shapingId}`,
    reads: ["getItem", "getTimeline", "getThread", "resolveRef"],
    ready: async (own) => {
      await expect(thread(own).getByRole("button", { name: /login-hardening/ })).toBeVisible();
      // Only the thread holds this chip.
      await expect(thread(own).getByRole("button", { name: /ghost/ })).toContainText("not found");
      await expect(topDialog(own).getByRole("region", { name: "Outcome" })).toBeVisible();
      await expect(timelineList(own)).toContainText("Waiting for you");
      await expect(timelineList(own)).toContainText("Cap the burst too?");
    },
  });
  expect(small.fixed.length).toBeGreaterThan(0);
  expect(budget(large)).toEqual(budget(small));
  expectOneBatchEach(small);
  expectOneBatchEach(large);
});

test("Small and large timeline: a change with a chip in a status reason and a waiting request", async ({
  browser,
  page,
}) => {
  test.slow();
  const ask = `Cap like ${chipMarkup("ghost", "change", "gone")}?`;
  const { ids } = await seedChat(page, {
    changes: [{ name: "per-ip-cap", start: true }],
    requests: [{ change: "per-ip-cap", ask, whyNow: "The cap needs it" }],
    messages: [{ author: "orchestrator", text: "hello" }],
  });
  const opened = await measureDialog(browser, page, {
    path: `/?d=change:${ids["per-ip-cap"]}`,
    reads: ["getItem", "getTimeline", "resolveRef"],
    arrange: timelineAfterStatus,
    ready: async (own) => {
      const chip = statusLine(own).getByRole("button", { name: /ghost/ });
      await expect(chip).toContainText("not found");
      await expect(timelineList(own)).toContainText("Waiting for you");
      await expect(timelineList(own).getByRole("button", { name: /Cap like/ })).toBeVisible();
    },
  });
  expect(opened.batches["resolveRef"]).toBe(1);
  expectOneBatchEach(opened);
});

/** Turns the large session has had before the one that holds the chips; each is one more Input. */
const EARLIER_TURNS = 5;

test("Small and large timeline: a session with chips in its activity and an ack line", async ({
  browser,
  page,
}) => {
  test.slow();
  const ready = async (own: Page) => {
    const list = (name: string) => topDialog(own).getByRole("list", { name, exact: true });
    await expect(list("Activity").getByRole("button", { name: /said/ })).toContainText("not found");
    await expect(list("Inputs").getByRole("button", { name: /acked/ })).toContainText("not found");
  };
  const turn = [{ kind: "start-turn" }, { kind: "finish-turn" }] as const;
  const results: Measured[] = [];
  for (const [scenario, earlier] of [
    ["idle", 0],
    ["activity", EARLIER_TURNS],
  ] as const) {
    await resetFixture(page);
    const { ids } = await seedTimeline(page, scenario);
    const main = ids["main"] ?? "";
    await driveSession(page, main, [
      ...Array.from({ length: earlier }, () => turn).flat(),
      { kind: "start-turn" },
      { kind: "acknowledge", line: `On ${chipMarkup("acked", "change", "gone-ack")}` },
      { kind: "message", text: `Reading ${chipMarkup("said", "change", "gone-said")}` },
    ]);
    const opened = await measureDialog(browser, page, {
      path: `/?d=session:${main}`,
      reads: ["getItem", "getActivity", "getSessionInputs", "resolveRef"],
      ready,
      arrange: inputsAfterActivity,
    });
    expect(opened.batches["resolveRef"], scenario).toBe(1);
    expectOneBatchEach(opened);
    results.push(opened);
  }
  const [small, large] = results;
  expect(small?.fixed.length).toBeGreaterThan(0);
  expect(large && budget(large)).toEqual(small && budget(small));
});
