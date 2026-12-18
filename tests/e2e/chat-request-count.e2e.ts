import { expect, test } from "@playwright/test";
import { chatMessages } from "./support/chat.ts";
import { chatCalls, resetFixture, seedChat, type ChatSeedArg } from "./support/fixture.ts";
import { measureRequests } from "./support/request-count.ts";

const FORGE_ITEMS: NonNullable<ChatSeedArg["forgeItems"]> = [
  { number: 1, kind: "issue", title: "First issue", state: "open" },
  { number: 2, kind: "pull-request", title: "First pull request", state: "open" },
  { number: 3, kind: "issue", title: "Second issue", state: "closed" },
  { number: 4, kind: "pull-request", title: "Second pull request", state: "merged" },
  { number: 5, kind: "issue", title: "Third issue", state: "open" },
];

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

function seed(repo: string, count: number, chips: number, widgets: number): ChatSeedArg {
  return {
    repo,
    changes: CHANGES.map((name) => ({ name, start: true })),
    requests: ASKS.map((ask) => ({ change: "alpha-change", ask, whyNow: "blocked" })),
    forgeItems: FORGE_ITEMS,
    messages: messages(count, chips, widgets),
  };
}

test("Chat read / One and thirty messages", async ({ browser, page }) => {
  await page.goto("/");
  await resetFixture(page);
  const one = await seedChat(page, seed("one", 1, 4, 2));
  const thirty = await seedChat(page, seed("thirty", 30, 40, 10));
  const results = [];
  for (const [id, last] of [
    [one.projectId, "message 1 "],
    [thirty.projectId, "message 30 "],
  ] as const) {
    results.push(
      await measureRequests(browser, page, {
        path: `/?d=chat:${id}`,
        ready: async (p) => {
          await expect(chatMessages(p).filter({ hasText: last })).toBeVisible();
          // Chips and cards have resolved once no placeholder label is left to settle.
          await expect(p.getByRole("link", { name: /First issue/ }).first()).toBeVisible();
        },
        serviceCalls: async (setup) => {
          const calls = await chatCalls(setup);
          return calls.listMessages + calls.resolveMany + calls.forgeLists + calls.related;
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
