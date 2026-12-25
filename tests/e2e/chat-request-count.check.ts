import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { chatMessages } from "./support/chat-dialog.ts";
import { chatCalls, seedChat, type ChatSeedArg } from "./support/chat-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { measureRequests, remoteNames, trackRemote, untilQuiet } from "./support/tracking.ts";

const FORGE_ITEMS: NonNullable<ChatSeedArg["forgeItems"]> = [
  { number: 1, kind: "issue", title: "First issue", state: "open" },
  { number: 2, kind: "pull-request", title: "First pull request", state: "open" },
  { number: 3, kind: "issue", title: "Second issue", state: "closed" },
  { number: 4, kind: "pull-request", title: "Second pull request", state: "merged" },
  { number: 5, kind: "issue", title: "Third issue", state: "open" },
];

/** The items with a stored copy that says what the forge says, fresh for a minute from the seed. */
const COPIED_ITEMS = FORGE_ITEMS.map((item) => ({ ...item, copy: item.state }));

const CHANGES = ["alpha-change", "beta-change", "gamma-change"];
const ASKS = ["Which token?", "Which store?"];

/** The four chip kinds a message can hold, in the form the seed expands or stores as is. */
const CHIPS = [
  (n: number) => `{change:${CHANGES[n % CHANGES.length]}}`,
  (n: number) => `{request:${ASKS[n % ASKS.length]}}`,
  (n: number) => `@[#${(n % 5) + 1}](ref:issue/${(n % 5) + 1}@1)`,
  (n: number) => `@[#${(n % 5) + 1}](ref:pull-request/${(n % 5) + 1}@1)`,
];

/** `count` messages of the orchestrator (it posts no routing notice) holding `chips` chips and `widgets` widgets in all. */
function messages(count: number, chips: number, widgets: number): ChatSeedArg["messages"] {
  return Array.from({ length: count }, (_, n) => {
    const here = Math.floor(((n + 1) * chips) / count) - Math.floor((n * chips) / count);
    const text = Array.from({ length: here }, (_unused, k) =>
      CHIPS[(n + k) % CHIPS.length]?.(n + k),
    ).join(" ");
    const cards = Math.floor(((n + 1) * widgets) / count) - Math.floor((n * widgets) / count);
    const widgetRefs = Array.from({ length: cards }, (_unused, k) =>
      k % 2 === 0 ? `{change:${CHANGES[n % CHANGES.length]}}` : `ref:issue/${(n % 5) + 1}@1`,
    );
    return {
      author: "orchestrator" as const,
      text: `message ${n + 1} ${text}`.trim(),
      ...(widgetRefs.length === 0 ? {} : { widgets: widgetRefs }),
    };
  });
}

function seed(
  repo: string,
  count: number,
  chips: number,
  widgets: number,
  forgeItems: NonNullable<ChatSeedArg["forgeItems"]> = COPIED_ITEMS,
): ChatSeedArg {
  return {
    repo,
    changes: CHANGES.map((name) => ({ name, start: true })),
    requests: ASKS.map((ask) => ({ change: "alpha-change", ask, whyNow: "blocked" })),
    forgeItems,
    messages: messages(count, chips, widgets),
  };
}

test("Chat read / One and thirty messages", async ({ launch, screen }) => {
  await resetFixture(screen);
  const results = [];
  for (const [chat, last] of [
    [seed("one", 1, 4, 2), "message 1 "],
    [seed("thirty", 30, 40, 10), "message 30 "],
  ] as const) {
    // Seeded right before its render: a copy is fresh for one minute of the real clock.
    const { projectId } = await seedChat(screen, chat);
    results.push(
      await measureRequests(launch, screen, {
        path: `/?d=chat:${projectId}`,
        ready: async (page) => {
          await expect(chatMessages(page).filter({ hasText: last })).toBeVisible();
          // Chips and cards have resolved once no placeholder label is left to settle.
          await expect(page.getByRole("link", /First issue/).first()).toBeVisible();
        },
        serviceCalls: async (setup) => {
          const calls = await chatCalls(setup);
          return (
            calls.listMessages +
            calls.resolveMany +
            calls.forgeLists +
            calls.forgeReads +
            calls.related
          );
        },
      }),
    );
  }
  const [small, large] = results;
  expect(small?.requests).toBeGreaterThan(0);
  expect(large?.requests).toBe(small?.requests);
  expect(small?.serviceCalls).toBeGreaterThan(0);
  expect(large?.serviceCalls).toBe(small?.serviceCalls);
});

/** `count` questions, each about a message of its own, naming a change and a Shaping. */
function questions(repo: string, count: number): ChatSeedArg {
  return {
    repo,
    changes: [{ name: "alpha-change", start: true }],
    shapings: [{ title: "Rate limits" }],
    messages: Array.from({ length: count }, (_, n) => [
      { author: "user" as const, text: `asked ${n + 1}` },
      {
        author: "orchestrator" as const,
        text: `question ${n + 1}`,
        question: {
          about: n * 2 + 1,
          choices: [
            { decision: "attach" as const, change: "alpha-change" },
            { decision: "shape" as const, shaping: "Rate limits" },
          ],
        },
      },
    ]).flat(),
  };
}

test("Questions add no request", async ({ launch, screen }) => {
  await resetFixture(screen);
  const results = [];
  for (const [repo, count] of [
    ["one-question", 1],
    ["ten-questions", 10],
  ] as const) {
    const { projectId } = await seedChat(screen, questions(repo, count));
    results.push(
      await measureRequests(launch, screen, {
        path: `/?d=chat:${projectId}`,
        ready: async (page) => {
          const last = page.getByRole("group", "Choices").last();
          await expect(last.getByRole("button", "Add to alpha-change")).toBeVisible();
          await expect(last.getByRole("button", "Add to Rate limits")).toBeVisible();
          await expect(page.getByRole("group", "Choices")).toHaveCount(count);
        },
        serviceCalls: async (setup) => {
          const calls = await chatCalls(setup);
          return calls.listMessages + calls.resolveMany + calls.related;
        },
      }),
    );
  }
  const [small, large] = results;
  expect(small?.requests).toBeGreaterThan(0);
  expect(large?.requests).toBe(small?.requests);
  expect(small?.serviceCalls).toBeGreaterThan(0);
  expect(large?.serviceCalls).toBe(small?.serviceCalls);
});

test("Items without copies cost one refresh", async ({ context, screen }) => {
  await resetFixture(screen);
  const chips = FORGE_ITEMS.map(({ kind, number }) => `@[#${number}](ref:${kind}/${number}@1)`);
  const { projectId } = await seedChat(screen, {
    forgeItems: FORGE_ITEMS,
    messages: [{ author: "orchestrator", text: `all ${chips.join(" ")}` }],
  });
  const tracker = await trackRemote(context);
  const before = (await chatCalls(screen)).forgeReads;
  await screen.navigate(`/?d=chat:${projectId}`, { waitUntil: "load" });
  const line = chatMessages(screen).filter({ hasText: "all" });
  for (const { title } of FORGE_ITEMS) {
    await expect(line.getByRole("link", { name: title, exact: false })).toBeVisible();
  }
  await untilQuiet(() => tracker.count);
  expect(remoteNames(tracker).filter((n) => n === "refreshForgeItems")).toHaveLength(1);
  expect((await chatCalls(screen)).forgeReads - before).toBe(1);
});
