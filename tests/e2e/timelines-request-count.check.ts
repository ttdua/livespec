import { beforeEach, test, type WebContext, type WebFixtures, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenLoaded } from "../../e2e/pending.ts";
import { chipMarkup } from "./support/chat-dialog.ts";
import { chatPost, seedChat } from "./support/chat-seed.ts";
import { openAnswered, openLoaded } from "./support/loaded-screen.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import {
  delayUntil,
  dialogGroup,
  dialogList,
  statusLine,
  timelineList,
  topDialog,
} from "./support/timelines-dialog.ts";
import {
  driveSession,
  idOf,
  seedTimeline,
  shapingOpenRequest,
  timelineReads,
} from "./support/timelines-seed.ts";
import { remoteName, remoteNames, trackRemote, untilQuiet } from "./support/tracking.ts";

/** The reference batch, the forge batch and the refresh of shown forge items: at most one of each on top of the fixed requests. */
const BATCHES = ["resolveRef", "resolveForgeItem", "refreshForgeItems"];

type Measured = { fixed: string[]; batches: Record<string, number>; reads: number };

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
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
  /** Names the fresh session. */
  session: string;
  path: string;
  /** The remote reads that must have answered before `ready` looks at the page. */
  reads: readonly string[];
  /** Resolves once the page shows the content under test. */
  ready: (screen: WebScreen) => Promise<void>;
  /** Prepares the session before the page is opened. */
  arrange?: (session: WebContext) => Promise<void>;
}>;

/** Opens the dialog in a fresh session; returns what it asked for once the page is quiet. */
async function measureDialog(
  launch: WebFixtures["launch"],
  setup: WebScreen,
  { session: name, path, reads, ready, arrange }: Opening,
): Promise<Measured> {
  const before = await timelineReads(setup);
  const session = await launch({ name });
  try {
    const tracker = await trackRemote(session);
    await arrange?.(session);
    await openAnswered(session, session.screen, path, reads);
    await ready(session.screen);
    await untilQuiet(() => tracker.count);
    return measured(remoteNames(tracker), (await timelineReads(setup)) - before);
  } finally {
    await session.dispose();
  }
}

async function changeShown(screen: WebScreen): Promise<void> {
  await expect(timelineList(screen).getByRole("listitem").first()).toBeVisible();
  await expect(dialogGroup(screen, "Sessions")).toBeVisible();
}

/** The worst order of the two reads: Inputs are only asked once the activity has been answered. */
async function inputsAfterActivity(session: WebContext): Promise<void> {
  const activity = session.waitForResponse((r) => remoteName(r.url) === "getActivity");
  await delayUntil(session, "getSessionInputs", () => activity);
}

/** The worst order of a change's two reads: the timeline arrives once the status has rendered. */
const timelineAfterStatus = (session: WebContext): Promise<void> =>
  delayUntil(session, "getTimeline", () =>
    expect(statusLine(session.screen)).toContainText("ghost"),
  );

const thread = (screen: WebScreen) => dialogList(screen, "Thread");

/** Expands `Define` in a fresh session; returns the fixed requests and service reads it caused. */
async function expandDefine(
  launch: WebFixtures["launch"],
  setup: WebScreen,
  { session: name, path }: Pick<Opening, "session" | "path">,
): Promise<Measured> {
  const session = await launch({ name });
  const { agent, screen } = session;
  try {
    const loaded = await openLoaded(session, screen, path, ["getItem", "getTimeline"]);
    await changeShown(screen);
    await whenLoaded(screen);
    const settling = await trackRemote(session);
    await untilQuiet(() => settling.count);
    await settling.stop();
    const before = await timelineReads(setup);
    const names = await loaded.remoteRequestsOf(
      () => agent.act("Expand the Define row of the timeline"),
      () => expect(dialogGroup(screen, "Brief")).toBeVisible(),
    );
    return measured(names, (await timelineReads(setup)) - before);
  } finally {
    await session.dispose();
  }
}

test("Small and large timeline", async ({ launch, screen }) => {
  const results: { opened: Measured; expanded: Measured }[] = [];
  for (const scenario of ["running", "large"] as const) {
    await resetFixture(screen);
    const path = `/?d=change:${idOf(await seedTimeline(screen, scenario), "per-ip-cap")}`;
    const opened = await measureDialog(launch, screen, {
      session: `open-${scenario}`,
      path,
      reads: ["getItem", "getTimeline"],
      ready: changeShown,
    });
    const expanded = await expandDefine(launch, screen, { session: `expand-${scenario}`, path });
    results.push({ opened, expanded });
  }
  const [small, large] = results;
  expect(small?.opened.fixed.length).toBeGreaterThan(0);
  expect(small?.opened.reads).toBeGreaterThan(0);
  for (const { opened, expanded } of results) {
    expectOneBatchEach(opened);
    expectOneBatchEach(expanded);
    expect(budget(expanded)).toEqual({ fixed: ["getItem"], reads: 1 });
  }
  expect(large && budget(large.opened)).toEqual(small && budget(small.opened));
});

test("Small and large timeline: a Shaping with an outcome, a waiting request and chips", async ({
  launch,
  screen,
}) => {
  const plain = idOf(await seedTimeline(screen, "shaping"), "Rate limits");
  const small = await measureDialog(launch, screen, {
    session: "shaping-small",
    path: `/?d=shaping:${plain}`,
    reads: ["getItem", "getTimeline", "getThread"],
    ready: async (own) => {
      await expect(thread(own)).toContainText("The survey covers it");
      await expect(timelineList(own).getByRole("listitem").first()).toBeVisible();
    },
  });
  await resetFixture(screen);
  const seeded = await seedTimeline(screen, "shaping-approved");
  const { projectId } = seeded;
  const shapingId = idOf(seeded, "Login review");
  const changeId = idOf(seeded, "login-hardening");
  await shapingOpenRequest(screen, { projectId, shapingId, changeId });
  const change = chipMarkup("login-hardening", "change", changeId);
  await chatPost(screen, {
    projectId,
    author: "orchestrator",
    text: `see ${change} ${chipMarkup("ghost", "change", "gone")} ${chipMarkup("#12", "issue", 12)}`,
    thread: shapingId,
  });
  const large = await measureDialog(launch, screen, {
    session: "shaping-large",
    path: `/?d=shaping:${shapingId}`,
    reads: ["getItem", "getTimeline", "getThread", "resolveRef"],
    ready: async (own) => {
      await expect(thread(own).getByRole("button", /login-hardening/)).toBeVisible();
      // Only the thread holds this chip.
      await expect(thread(own).getByRole("button", /ghost/)).toContainText("not found");
      await expect(thread(own).getByRole("link", /#12/)).toBeVisible();
      await expect(topDialog(own).getByRole("region", "Outcome")).toBeVisible();
      await expect(timelineList(own)).toContainText("Waiting for you");
      await expect(timelineList(own)).toContainText("Cap the burst too?");
    },
  });
  expect(small.fixed.length).toBeGreaterThan(0);
  expect(budget(large)).toEqual(budget(small));
  expectOneBatchEach(small);
  // Issue 12 has no copy, so the dialog asks for it once.
  expect(large.batches).toEqual({ resolveRef: 1, resolveForgeItem: 1, refreshForgeItems: 1 });
});

test("Small and large timeline: a change with a chip in a status reason and a waiting request", async ({
  launch,
  screen,
}) => {
  const ask = `Cap like ${chipMarkup("ghost", "change", "gone")}?`;
  const seeded = await seedChat(screen, {
    changes: [{ name: "per-ip-cap", start: true }],
    requests: [{ change: "per-ip-cap", ask, whyNow: "The cap needs it" }],
    messages: [{ author: "orchestrator", text: "hello" }],
  });
  const opened = await measureDialog(launch, screen, {
    session: "reason-chip",
    path: `/?d=change:${idOf(seeded, "per-ip-cap")}`,
    reads: ["getItem", "getTimeline", "resolveRef"],
    arrange: timelineAfterStatus,
    ready: async (own) => {
      const chip = statusLine(own).getByRole("button", /ghost/);
      await expect(chip).toContainText("not found");
      await expect(timelineList(own)).toContainText("Waiting for you");
      await expect(timelineList(own).getByRole("button", /Cap like/)).toBeVisible();
    },
  });
  expect(opened.batches["resolveRef"]).toBe(1);
  expectOneBatchEach(opened);
});

/** Turns the large session has had before the one that holds the chips; each is one more Input. */
const EARLIER_TURNS = 5;

test("Small and large timeline: a session with chips in its activity and an ack line", async ({
  launch,
  screen,
}) => {
  const ready = async (own: WebScreen) => {
    await expect(dialogList(own, "Activity").getByRole("button", /said/)).toContainText(
      "not found",
    );
    await expect(dialogList(own, "Inputs").getByRole("button", /acked/)).toContainText("not found");
  };
  const turn = [{ kind: "start-turn" }, { kind: "finish-turn" }] as const;
  const results: Measured[] = [];
  for (const [scenario, earlier] of [
    ["idle", 0],
    ["activity", EARLIER_TURNS],
  ] as const) {
    await resetFixture(screen);
    const main = idOf(await seedTimeline(screen, scenario), "main");
    await driveSession(screen, main, [
      ...Array.from({ length: earlier }, () => turn).flat(),
      { kind: "start-turn" },
      { kind: "acknowledge", line: `On ${chipMarkup("acked", "change", "gone-ack")}` },
      { kind: "message", text: `Reading ${chipMarkup("said", "change", "gone-said")}` },
    ]);
    const opened = await measureDialog(launch, screen, {
      session: `session-${scenario}`,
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
