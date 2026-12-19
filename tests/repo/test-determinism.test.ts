import { Glob } from "bun";
import { describe, expect, test } from "bun:test";
import {
  bareWaits,
  freedPortCalls,
  meaningTimers,
  reconcile,
  timeoutOverrides,
  trimmedLine,
  writeThenExec,
  type Allowed,
  type Keyed,
} from "./determinism-scan";
import { ROOT } from "./helpers";

describe("meaningTimers", () => {
  test("flags a fake that ends a turn with setTimeout", () => {
    const source = `function end() {\n  setTimeout(() => finish(), 10);\n}\n`;
    expect(meaningTimers("fake.ts", source)).toEqual([2]);
  });
  test("flags setInterval and sleep", () => {
    expect(
      meaningTimers("f.ts", `setInterval(a, 1);\nawait Bun.sleep(5);\nawait sleep(5);`),
    ).toEqual([1, 2, 3]);
  });
  test("ignores comments, strings and templates", () => {
    const source = `// setTimeout(a, 1)\nconst a = "setTimeout(x)";\nconst b = \`\${1} setInterval(x)\`;\n/* sleep(1) */`;
    expect(meaningTimers("f.ts", source)).toEqual([]);
  });
});

describe("freedPortCalls", () => {
  test("flags a fetch of a stopped server's url", () => {
    const source = [
      `test("a", async () => {`,
      `  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });`,
      `  server.stop();`,
      `  await fetch(server.url);`,
      `});`,
    ].join("\n");
    expect(freedPortCalls("a.test.ts", source)).toEqual([3]);
  });
  test("accepts a fetch before the stop", () => {
    const source = `const server = Bun.serve({ hostname: "127.0.0.1" });\nawait fetch(server.url);\nserver.stop();`;
    expect(freedPortCalls("a.test.ts", source)).toEqual([]);
  });
  test("does not carry a stop into the next test", () => {
    const source = [
      `test("a", () => {`,
      `  const server = Bun.serve({ hostname: "127.0.0.1" });`,
      `  server.stop();`,
      `});`,
      `test("b", async () => {`,
      `  await fetch(server.url);`,
      `});`,
    ].join("\n");
    expect(freedPortCalls("a.test.ts", source)).toEqual([]);
  });
});

describe("writeThenExec", () => {
  test("flags chmod 0o755 followed by a spawn of the same path", () => {
    const source = [
      `await writeFile(script, "#!/bin/sh");`,
      `await chmod(script, 0o755);`,
      `Bun.spawn([script]);`,
    ].join("\n");
    expect(writeThenExec("a.test.ts", source)).toEqual([2]);
  });
  test("accepts a non-executable mode", () => {
    expect(writeThenExec("a.ts", `await chmod(file, 0o600);\nBun.spawn([file]);`)).toEqual([]);
  });
  test("accepts an executable file that is never run", () => {
    expect(writeThenExec("a.ts", `await chmod(file, 0o755);\nBun.spawn([other]);`)).toEqual([]);
  });
});

describe("timeoutOverrides", () => {
  test("flags a 20000 ms timeout without a reason", () => {
    expect(timeoutOverrides("a.test.ts", `test("x", async () => {\n}, 20000);`)).toEqual([
      { line: 2, ms: 20000 },
    ]);
  });
  test("handles underscore separators and the options form", () => {
    expect(timeoutOverrides("a.ts", `test("x", () => {}, { timeout: 20_000 });`)).toEqual([
      { line: 1, ms: 20000 },
    ]);
  });
  test("resolves a module const", () => {
    const source = `const SLOW = 30_000;\ntest("x", () => {\n}, SLOW);`;
    expect(timeoutOverrides("a.ts", source)).toEqual([{ line: 3, ms: 30000 }]);
  });
  test("flags setDefaultTimeout", () => {
    expect(timeoutOverrides("a.ts", `setDefaultTimeout(15000);`)).toEqual([{ line: 1, ms: 15000 }]);
  });
  test("accepts 5000 ms and below", () => {
    expect(timeoutOverrides("a.ts", `test("x", () => {\n}, 5000);`)).toEqual([]);
  });
  test("accepts a reason comment on the same or previous line", () => {
    expect(
      timeoutOverrides("a.ts", `test("x", () => {\n}, 20000); // timeout: spawns a build`),
    ).toEqual([]);
    expect(
      timeoutOverrides("a.ts", `// timeout: spawns a build\ntest("x", () => {}, 20000);`),
    ).toEqual([]);
  });
  test("ignores overrides in comments, strings and templates", () => {
    const source = [
      `// }, 20000)`,
      `const a = "}, 20000)";`,
      "const b = `x ${1} }, 20000)`;",
      `/* { timeout: 20000 } */`,
    ].join("\n");
    expect(timeoutOverrides("a.ts", source)).toEqual([]);
  });
  test("still finds an override after a regex literal and a division", () => {
    const source = [
      `const r = /["'}]/g;`,
      `const half = total / 2; const other = total / 3;`,
      `test("x", () => {`,
      `}, 20000);`,
    ].join("\n");
    expect(timeoutOverrides("a.ts", source)).toEqual([{ line: 4, ms: 20000 }]);
  });
  test("finds an override after a template with a nested expression", () => {
    const source = 'const s = `a ${ {b: 1}.b } c`;\ntest("x", () => {\n}, 20000);';
    expect(timeoutOverrides("a.ts", source)).toEqual([{ line: 3, ms: 20000 }]);
  });
});

describe("bareWaits", () => {
  test("flags a direct waitForTimeout", () => {
    expect(bareWaits("tests/e2e/a.e2e.ts", `await page.waitForTimeout(1500);`)).toEqual([1]);
  });
  test("accepts the quietFor helper itself", () => {
    const source = `page.waitForTimeout(ms)`;
    expect(bareWaits("tests/e2e/support/quiet.ts", source)).toEqual([]);
  });
  test("ignores a mention in a comment", () => {
    expect(bareWaits("tests/e2e/a.e2e.ts", `// no waitForTimeout(1) here`)).toEqual([]);
  });
});

describe("reconcile", () => {
  const found: Keyed[] = [
    { file: "a.ts", line: "x" },
    { file: "a.ts", line: "x" },
  ];
  test("accepts offences up to the listed count", () => {
    expect(reconcile(found, [{ file: "a.ts", line: "x", count: 2 }])).toEqual({
      unlisted: [],
      stale: [],
    });
  });
  test("names an offence beyond the count", () => {
    expect(reconcile(found, [{ file: "a.ts", line: "x", count: 1 }]).unlisted).toEqual(["a.ts: x"]);
  });
  test("names a stale entry", () => {
    expect(reconcile([], [{ file: "b.ts", line: "y", count: 1 }]).stale).toEqual(["b.ts: y"]);
  });
});

type Scan = (file: string, source: string) => number[];
type Source = { readonly file: string; readonly text: string };

async function load(
  patterns: readonly string[],
  exclude: (file: string) => boolean = () => false,
): Promise<Source[]> {
  const files = new Set<string>();
  for (const pattern of patterns) {
    for await (const file of new Glob(pattern).scan({ cwd: ROOT })) {
      if (!file.includes("node_modules/") && !exclude(file)) files.add(file);
    }
  }
  return Promise.all(
    [...files]
      .toSorted()
      .map(async (file) => ({ file, text: await Bun.file(`${ROOT}/${file}`).text() })),
  );
}

function offences(sources: readonly Source[], scan: Scan): Keyed[] {
  return sources.flatMap(({ file, text }) =>
    scan(file, text).map((line) => ({ file, line: trimmedLine(text, line) })),
  );
}

const isTestFile = (file: string) => file.endsWith(".test.ts");

type Reasoned = Allowed & { readonly reason: string };

/** R1 allow-list: bounded waits and keep-alives that decide no outcome. */
const TIMER_ALLOWED: readonly Reasoned[] = [
  {
    file: "e2e/chrome-headless.ts",
    line: "await new Promise((resolve) => setTimeout(resolve, 50));",
    count: 1,
    reason: "start poll, bounded by STARTUP_TIMEOUT_MS; waits for the port to listen",
  },
  {
    file: "e2e/chrome-headless.ts",
    line: 'const timer = setTimeout(() => signalGroup("SIGKILL"), STOP_GRACE_MS);',
    count: 1,
    reason: "stop grace timer; escalates to SIGKILL, cleared when the child exits",
  },
  {
    file: "packages/contracts/src/testing/agent-session.ts",
    line: "for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0));",
    count: 1,
    reason: "yields n event-loop turns; counts turns, reads no clock and decides no outcome",
  },
  {
    file: "packages/contracts/src/testing/agent-session.ts",
    line: "await new Promise((resolve) => setTimeout(resolve, 10));",
    count: 1,
    reason: "`until` poll, bounded by an iteration count",
  },
  {
    file: "packages/contracts/src/testing/forge.ts",
    line: "if (i > 0) await new Promise((resolve) => setTimeout(resolve, POLL_MS));",
    count: 2,
    reason:
      "both POLL_MS polls of a real forge's eventually consistent search index, bounded by attempts",
  },
  {
    file: "packages/mcp-library/test/fixtures/silent-server.ts",
    line: "setInterval(() => {}, 1000);",
    count: 1,
    reason: "keep-alive of a server that never answers; the empty callback decides nothing",
  },
  {
    file: "packages/model-pools/test/fixtures/fake-acp-agent.ts",
    line: "setInterval(() => {}, 1000);",
    count: 2,
    reason: "keep-alive that holds the process open; the empty callback decides nothing",
  },
  {
    file: "packages/session-pool/src/testing/fake-acp-agent.ts",
    line: "setInterval(() => {",
    count: 1,
    reason: "reads the control file the test appends to; every effect is an explicit control line",
  },
  {
    file: "packages/session-pool/src/testing/support.ts",
    line: "await Bun.sleep(5);",
    count: 1,
    reason: "`until` poll, bounded by its timeout",
  },
  {
    file: "tests/web/support/helpers.ts",
    line: "setTimeout(fn, ms) {",
    count: 1,
    reason:
      "recording wrapper over the injected timer port; schedules only what the code under test asks for",
  },
  {
    file: "tests/web/support/helpers.ts",
    line: "const id = systemTimers.setTimeout(",
    count: 1,
    reason: "recording wrapper over the injected timer port",
  },
  {
    file: "tests/web/support/sessions.ts",
    line: "await Bun.sleep(5);",
    count: 1,
    reason: "`until` poll, bounded by its timeout",
  },
];

describe("repository rules", () => {
  test("R1: fakes, seeds and fixtures carry no meaning-carrying timer", async () => {
    const sources = await load(
      [
        "packages/*/src/testing/**/*.ts",
        "packages/*/src/fakes/**/*.ts",
        "packages/*/test/fixtures/**/*.ts",
        "apps/web/src/lib/features/dev-fixture/**/*.ts",
        "tests/*/support/**/*.ts",
        "e2e/**/*.ts",
      ],
      isTestFile,
    );
    const { unlisted, stale } = reconcile(offences(sources, meaningTimers), TIMER_ALLOWED);
    expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] });
  });

  test("R2: no call to a just-freed port", async () => {
    const sources = await load(["**/*.test.ts"]);
    expect(offences(sources, freedPortCalls)).toEqual([]);
  });

  test("R3: no write-then-exec in tests", async () => {
    const sources = await load(["**/*.test.ts", "**/testing/**/*.ts", "tests/**/support/**/*.ts"]);
    expect(offences(sources, writeThenExec)).toEqual([]);
  });

  test("R4: timeout overrides carry a reason or sit in the baseline", async () => {
    const sources = await load(["**/*.test.ts"]);
    const found = sources.flatMap(({ file, text }) =>
      timeoutOverrides(file, text).map(({ line }) => ({ file, line: trimmedLine(text, line) })),
    );
    const baseline = (await Bun.file(`${ROOT}/tests/repo/timeout-baseline.json`).json()) as {
      entries: (Allowed & { ms: number })[];
    };
    const { unlisted, stale } = reconcile(found, baseline.entries);
    expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] });
    expect(
      baseline.entries.filter((e) => e.file === "tests/web/dev-fixture/fixture-modes.test.ts"),
    ).toEqual([]);
  });

  test("R5: no bare waitForTimeout under tests/e2e or tests/journeys", async () => {
    const sources = await load(["tests/e2e/**/*.ts", "tests/journeys/**/*.ts"]);
    expect(offences(sources, bareWaits)).toEqual([]);
  });
});
