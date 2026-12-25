import { afterEach, describe, expect, test } from "bun:test";
import type { Message } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { estimateTokens } from "../../src/domain/context-budget.ts";
import { shortenEvenly } from "../../src/runtime/result-limit.ts";
import { messageText } from "../testing/faux-model-source.ts";
import { ROUTER_1, setupRuntime, type RuntimeKit } from "../testing/runtime-kit.ts";
import { P1 } from "../testing/testbed.ts";

let kit: RuntimeKit | undefined;
afterEach(async () => {
  await kit?.dispose();
  kit = undefined;
});

const SMALL = { id: ROUTER_1, contextWindow: 32_000, maxTokens: 4000 };
const TOOL_RESULT = 3200;
const TOOL_ROUND = 4800;

type Call = readonly [string, Parameters<typeof fauxToolCall>[1]];
const search: Call = ["search_project", { query: "x" }];

/** The tool results of the request after one round of `calls`, each search finding `found`. */
async function resultsOf(
  calls: readonly Call[],
  found: string,
  model = SMALL,
): Promise<readonly Message[]> {
  kit = await setupRuntime({
    models: [model],
    found: () => found,
    script: [
      fauxAssistantMessage(
        calls.map(([name, args]) => fauxToolCall(name, args)),
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("done"),
    ],
  });
  await kit.wake(P1, "go");
  return kit.requestAfter(1).filter((message) => message.role === "toolResult");
}

const tokens = (messages: readonly Message[]) =>
  messages.reduce((sum, message) => sum + estimateTokens(messageText(message)), 0);

const LEFT_OUT = /\[… (\d+) characters left out …\]/;

describe("limits of what a run reads", () => {
  test("Parallel tool results", async () => {
    const results = await resultsOf(
      Array.from({ length: 5 }, () => search),
      "r".repeat(50_000),
    );
    expect(results).toHaveLength(5);
    expect(tokens(results)).toBeLessThanOrEqual(TOOL_ROUND);
    for (const result of results) {
      const text = messageText(result);
      const left = Number(LEFT_OUT.exec(text)?.[1]);
      // The JSON text of 50 000 characters has four characters more.
      expect(text.replace(LEFT_OUT, "").replaceAll("\n", "").length + left).toBe(50_004);
    }
  });

  test("one result alone takes 10 % of the window", async () => {
    const results = await resultsOf([search], "r".repeat(50_000));
    expect(tokens(results)).toBeLessThanOrEqual(TOOL_RESULT);
    expect(tokens(results)).toBeGreaterThan(TOOL_RESULT - 10);
  });

  test("a result that is not English takes 10 % of the window", async () => {
    const results = await resultsOf([search], "中".repeat(50_000));
    expect(tokens(results)).toBeLessThanOrEqual(TOOL_RESULT);
  });

  test("a result that fits is unchanged", async () => {
    const [result] = await resultsOf([search, search], "short");
    expect(result === undefined ? "" : messageText(result)).toBe('["short"]');
  });

  test("an error the harness writes is limited too", async () => {
    const results = await resultsOf(
      [["search_project", { query: 1, extra: "a".repeat(50_000) }]],
      "",
    );
    expect(results.map(messageText).join("")).toMatch(LEFT_OUT);
    expect(messageText(results[0] as Message)).toStartWith("<harness>\n[error] ");
    expect(tokens(results)).toBeLessThanOrEqual(TOOL_RESULT);
  });
});

describe("shortening several texts within one budget", () => {
  test("texts that fit together are unchanged", () => {
    expect(shortenEvenly(["a".repeat(70), "b"], 21)).toEqual(["a".repeat(70), "b"]);
  });

  test("a short text stays whole and the long ones share the rest evenly", () => {
    const [short, first, second] = shortenEvenly(
      ["short", "a".repeat(10_000), "b".repeat(20_000)],
      1002,
    );
    expect(short).toBe("short");
    const sizes = [first, second].map((text) => estimateTokens(text ?? ""));
    for (const size of sizes) {
      expect(size).toBeLessThanOrEqual(500);
      expect(size).toBeGreaterThan(495);
    }
  });
});
