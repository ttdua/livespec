import { describe, expect, test } from "bun:test";
import { reconcile, trimmedLine, type Keyed } from "./determinism-scan";
import { ROOT, repoFiles } from "./helpers";
import { guardedFiles, judgedAgentCalls, nativeCalls, parseNativeActions } from "./native-actions";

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
  test("counts a call of navigateInApp, but not its declaration or import", () => {
    const source = [
      `import { navigateInApp } from "./support/navigate-in-app.ts";`,
      `export async function navigateInApp(screen, href) {}`,
      `await navigateInApp(screen, "/x");`,
      `await nav.navigateInApp(screen, "/y");`,
    ].join("\n");
    expect(calls(source)).toEqual([3, 4]);
  });
  test("skips generic arguments with parentheses, brackets and arrows", () => {
    expect(calls(`await screen.evaluate<(string | null)[]>(() => []);`)).toEqual([1]);
    expect(calls(`await screen.evaluate<Map<string, () => void>>(() => m);`)).toEqual([1]);
    expect(calls(`if (row.click < limit && a > (b)) done();`)).toEqual([]);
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
    expect(judgedAgentCalls("a.check.ts", `await agent?.assert("x");`)).toEqual([1]);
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

const GUARDED = ["tests/journeys/**/*.ts", "tests/e2e/**/*.ts"];

describe("guardedFiles", () => {
  test("keeps every new file under tests/e2e, whatever its folder or suffix", () => {
    const files = [
      "tests/e2e/a.check.ts",
      "tests/e2e/helper.ts",
      "tests/e2e/support/new-helper.ts",
      "tests/e2e/support/deep/quiet.ts",
      "tests/e2e/support/quiet-window.ts",
      "tests/journeys/support/seed.ts",
    ];
    expect(guardedFiles(files)).toEqual(files);
  });
  test("leaves out only the old Playwright files", () => {
    const old = ["fixture", "chat", "loaded-page", "notification-stub", "quiet", "request-count"];
    const files = [
      "tests/e2e/a.e2e.ts",
      "tests/e2e/support/port.ts",
      ...old.map((name) => `tests/e2e/support/${name}.ts`),
    ];
    expect(guardedFiles(files)).toEqual([]);
  });
});

async function sources(patterns: readonly string[], select: (files: string[]) => string[]) {
  const files = select(await repoFiles(patterns));
  return Promise.all(
    files.map(async (file) => ({ file, text: await Bun.file(`${ROOT}/${file}`).text() })),
  );
}

async function offences(
  patterns: readonly string[],
  scan: (file: string, source: string) => number[],
  select: (files: string[]) => string[] = (files) => files,
): Promise<Keyed[]> {
  return (await sources(patterns, select)).flatMap(({ file, text }) =>
    scan(file, text).map((line) => ({ file, line: trimmedLine(text, line) })),
  );
}

test("every native call is listed, and every entry has its call", async () => {
  const listed = parseNativeActions(
    await Bun.file(`${ROOT}/tests/repo/native-actions.json`).json(),
  );
  const found = await offences(GUARDED, nativeCalls, guardedFiles);
  const { unlisted, stale } = reconcile(found, listed);
  expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] });
});

test("no technical check lets the model judge a result", async () => {
  expect(await offences(["tests/e2e/**/*.ts"], judgedAgentCalls)).toEqual([]);
});
