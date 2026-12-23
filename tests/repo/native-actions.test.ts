import { describe, expect, test } from "bun:test";
import { reconcile, trimmedLine, type Keyed } from "./determinism-scan";
import { ROOT, repoFiles } from "./helpers";
import { judgedAgentCalls, nativeCalls, parseNativeActions } from "./native-actions";

const calls = (source: string) => nativeCalls("a.check.ts", source);

describe("nativeCalls", () => {
  test("counts a locator action, also at the end of a chain", () => {
    expect(calls(`await screen.getByRole("button", "Save").tap();`)).toEqual([1]);
    expect(calls(`await row\n  .getByRole("button")\n  .click();`)).toEqual([3]);
  });
  test("counts keyboard, mouse, history and evaluate calls", () => {
    expect(calls(`await screen.keyboard.press("Escape");`)).toEqual([1]);
    expect(calls(`await screen.keyboard.type("a");\nawait screen.mouse.move(0, 0);`)).toEqual([
      1, 2,
    ]);
    expect(calls(`await screen.back();`)).toEqual([1]);
    expect(calls(`await screen.evaluate(() => 1);`)).toEqual([1]);
    expect(calls(`await screen.evaluate<number>(() => 1);`)).toEqual([1]);
  });
  test("counts each call of a line", () => {
    expect(calls(`await a.tap(); await b.tap();`)).toEqual([1, 1]);
  });
  test("counts an evaluate once, whatever its page function calls", () => {
    const source = `await screen.evaluate(() => {\n  editor.focus();\n  anchor.click();\n});\nawait a.tap();`;
    expect(calls(source)).toEqual([1, 5]);
  });
  test("leaves agent steps, page loads, comments and strings alone", () => {
    expect(calls(`await agent.act("Click Save");`)).toEqual([]);
    expect(calls(`await screen.navigate("/"); await screen.reload();`)).toEqual([]);
    expect(calls(`// await x.tap();\nconst s = ".fill(";`)).toEqual([]);
  });
  test("leaves opening pages, watching requests, the clock and second sessions alone", () => {
    const source = [
      `await context.route(/x/, (r) => r.continue());`,
      `await context.trackRequests(/x/);`,
      `await context.clock.fastForward(1000);`,
      `await context.newScreen("/");`,
      `await launch({ name: "other" });`,
      `await context.addInitScript(() => {});`,
    ].join("\n");
    expect(calls(source)).toEqual([]);
  });
  test("leaves clearing a tracker or the storage alone, but counts clearing a field", () => {
    expect(calls(`tracker.clear();\nawait context.storage.clear();`)).toEqual([]);
    expect(calls(`const sent = await context.trackRequests(x);\nsent.clear();`)).toEqual([]);
    expect(calls(`const sent = await trackRemote(context);\nsent.clear();`)).toEqual([]);
    expect(calls(`await field.clear();`)).toEqual([1]);
  });
});

describe("judgedAgentCalls", () => {
  test("reports model-judged results", () => {
    const source = `await agent.assert("x");\nawait agent.waitFor("y");\nawait user.agent.extract("z");`;
    expect(judgedAgentCalls("a.check.ts", source)).toEqual([1, 2, 3]);
    expect(judgedAgentCalls("a.check.ts", `await agent.act("x"); // agent.assert(`)).toEqual([]);
  });
});

describe("parseNativeActions", () => {
  const entry = {
    file: "tests/e2e/a.check.ts",
    line: "await x.tap();",
    count: 1,
    test: "a title",
    kind: "not-replayable",
    reason: "no visible change",
  };
  test("accepts a complete entry", () => {
    expect(parseNativeActions([entry])).toEqual([{ ...entry, kind: "not-replayable" }]);
  });
  test.each([
    ["an empty reason", { reason: " " }],
    ["an empty test", { test: "" }],
    ["an unknown kind", { kind: "faster" }],
    ["a count below one", { count: 0 }],
  ])("refuses %s and names the entry", (_, bad) => {
    expect(() => parseNativeActions([{ ...entry, ...bad }])).toThrow(
      "tests/e2e/a.check.ts: await x.tap();",
    );
  });
  test("refuses a second entry for the same file and line", () => {
    expect(() => parseNativeActions([entry, entry])).toThrow("listed twice");
  });
});

/** Files whose native calls must be listed; the old Playwright files are not among them. */
const GUARDED = [
  "tests/journeys/**/*.ts",
  "tests/e2e/**/*.check.ts",
  "tests/e2e/support/{app-fixture,tracking,loaded-screen,chat-dialog,notification-recorder,quiet-window}.ts",
];

async function sources(patterns: readonly string[]) {
  const files = await repoFiles(patterns);
  return Promise.all(
    files.map(async (file) => ({ file, text: await Bun.file(`${ROOT}/${file}`).text() })),
  );
}

async function offences(
  patterns: readonly string[],
  scan: (file: string, source: string) => number[],
): Promise<Keyed[]> {
  return (await sources(patterns)).flatMap(({ file, text }) =>
    scan(file, text).map((line) => ({ file, line: trimmedLine(text, line) })),
  );
}

test("every native call is listed, and every entry has its call", async () => {
  const listed = parseNativeActions(
    await Bun.file(`${ROOT}/tests/repo/native-actions.json`).json(),
  );
  const { unlisted, stale } = reconcile(await offences(GUARDED, nativeCalls), listed);
  expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] });
});

test("no technical check lets the model judge a result", async () => {
  expect(await offences(["tests/e2e/**/*.ts"], judgedAgentCalls)).toEqual([]);
});
