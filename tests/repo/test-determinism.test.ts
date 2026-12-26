import { describe, expect, test } from "bun:test";
import {
  bareNavigations,
  bareWaits,
  droppedPollEffects,
  earlyReadyChecks,
  freedPortCalls,
  hardcodedOrigins,
  injectedDeadlines,
  lateRequestListeners,
  meaningTimers,
  gitEnvLeaks,
  nestedWebBuilds,
  ownWebBuilds,
  reconcile,
  timeoutOverrides,
  trimmedLine,
  type Allowed,
  type Keyed,
} from "./determinism-scan";
import { DEADLINE_ALLOWED } from "./deadline-allow-list";
import { CARGO_ALLOWED, WRITTEN_PROGRAM_ALLOWED } from "./executable-allow-list";
import { callsCargo, cargoRuns, writeThenExec } from "./executable-scan";
import { ROOT, repoFiles } from "./helpers";
import { TIMER_ALLOWED } from "./timer-allow-list";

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

describe("freedPortCalls identifiers", () => {
  test("treats a `$` in the server name literally", () => {
    const source = `const $s = Bun.serve({ hostname: "127.0.0.1" });\n$s.stop();\nawait fetch($s.url);`;
    expect(freedPortCalls("a.test.ts", source)).toEqual([2]);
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

describe("timeoutOverrides gaps", () => {
  test("evaluates a sum of a const and a number", () => {
    const source = `const IDLE_MS = 100_000;\ntest("x", () => {\n}, IDLE_MS + 120_000);`;
    expect(timeoutOverrides("a.ts", source)).toEqual([{ line: 3, ms: 220000 }]);
  });
  test("takes the literal part of a sum with an unresolved identifier as a lower bound", () => {
    const source = `const IDLE_MS = SECONDS * 1000 + 10_000;\nsetDefaultTimeout(IDLE_MS + 120_000);`;
    expect(timeoutOverrides("a.ts", source)).toEqual([{ line: 2, ms: 120000 }]);
  });
  test("ignores a lone unresolved identifier", () => {
    expect(timeoutOverrides("a.ts", `setDefaultTimeout(UNKNOWN);`)).toEqual([]);
  });
  test("evaluates a sum in the options form", () => {
    const source = `const A = 4_000;\ntest("x", () => {}, { timeout: A + 4_000 });`;
    expect(timeoutOverrides("a.ts", source)).toEqual([{ line: 2, ms: 8000 }]);
  });
  test("finds timeout after other options in the options object", () => {
    expect(timeoutOverrides("a.ts", `test("x", () => {}, { retry: 2, timeout: 20_000 });`)).toEqual(
      [{ line: 1, ms: 20000 }],
    );
  });
  test("finds timeout as the first option when the object is the second argument", () => {
    expect(timeoutOverrides("a.ts", `test("x", { timeout: 20_000 }, () => {});`)).toEqual([
      { line: 1, ms: 20000 },
    ]);
  });
  test("ignores a timeout property outside a test call", () => {
    const source = `expect(res.rows).toEqual([{ timeout: 7000 }]);\nconst o = { a: 1, timeout: 9000 };`;
    expect(timeoutOverrides("a.ts", source)).toEqual([]);
  });
  test("finds an expression-bodied arrow", () => {
    expect(timeoutOverrides("a.ts", `test("x", () => foo(), 20000);`)).toEqual([
      { line: 1, ms: 20000 },
    ]);
  });
  test("does not count a trailing number of a non-test call", () => {
    expect(timeoutOverrides("a.ts", `retry(() => foo(), 20000);`)).toEqual([]);
  });
  test("counts one override once", () => {
    expect(timeoutOverrides("a.ts", `test("x", () => {\n}, 20000);`)).toHaveLength(1);
  });
});

describe("bareWaits", () => {
  test("flags a direct waitForTimeout", () => {
    expect(bareWaits("tests/e2e/a.check.ts", `await screen.waitForTimeout(1500);`)).toEqual([1]);
  });
  test("accepts the quietFor helper itself", () => {
    expect(bareWaits("tests/e2e/support/quiet-window.ts", `setTimeout(done, ms)`)).toEqual([]);
  });
  test("exempts no other support file from waitForTimeout", () => {
    const source = `page.waitForTimeout(ms)`;
    expect(bareWaits("tests/e2e/support/quiet.ts", source)).toEqual([1]);
  });
  test("ignores a mention in a comment", () => {
    expect(bareWaits("tests/e2e/a.check.ts", `// no waitForTimeout(1) here`)).toEqual([]);
  });
  test("flags setTimeout and Bun.sleep in an e2e spec", () => {
    const source = `await new Promise((r) => setTimeout(r, 50));\nawait Bun.sleep(5);`;
    expect(bareWaits("tests/e2e/a.check.ts", source)).toEqual([1, 2]);
  });
  test("leaves timers in support helpers to R1", () => {
    expect(bareWaits("tests/e2e/support/a.ts", `setTimeout(a, 1);`)).toEqual([]);
  });
});

describe("bareNavigations", () => {
  test("flags a journey that navigates without waiting for hydration", () => {
    const source = `await screen.navigate("/");\nawait other.navigate("/x");`;
    expect(bareNavigations("tests/journeys/a.journey.ts", source)).toEqual([1, 2]);
  });
  test("flags a journey that reloads, which waits for load and not for hydration", () => {
    const source = `await screen.reload();`;
    expect(bareNavigations("tests/journeys/a.journey.ts", source)).toEqual([1]);
  });
  test("accepts the openPage helper itself and ignores a comment", () => {
    const source = `await screen.navigate(path);`;
    expect(bareNavigations("e2e/pending.ts", source)).toEqual([]);
    expect(bareNavigations("tests/journeys/a.journey.ts", `// screen.navigate("/")`)).toEqual([]);
  });
});

describe("injectedDeadlines", () => {
  const body = (extra: string, assertion: string) =>
    `test("a", async () => {\n${extra}  const e = await failure({ timeoutMs: 200 });\n  ${assertion}\n});`;
  test("flags a numeric deadline with a timeout assertion", () => {
    expect(injectedDeadlines("a.test.ts", body("", `expect(e.code).toBe("timeout");`))).toEqual([
      2,
    ]);
  });
  test("flags timedOut", () => {
    expect(injectedDeadlines("a.test.ts", body("", `expect(r.timedOut).toBe(true);`))).toEqual([2]);
  });
  test("accepts an injected ManualTimers", () => {
    const extra = `  const timers = new ManualTimers();\n`;
    expect(injectedDeadlines("a.test.ts", body(extra, `expect(e.code).toBe("timeout");`))).toEqual(
      [],
    );
  });
  test("scopes per test case", () => {
    const source = [
      `test("a", async () => {`,
      `  const timers = new ManualTimers();`,
      `  await probe({ timeoutMs: 600_000, timers });`,
      `  expect(code).toBe("timeout");`,
      `});`,
      `test("b", async () => {`,
      `  await probe({ timeoutMs: 200 });`,
      `  expect(code).toBe("timeout");`,
      `});`,
    ].join("\n");
    expect(injectedDeadlines("a.test.ts", source)).toEqual([7]);
  });
  test("ignores a test without a timeout assertion", () => {
    expect(injectedDeadlines("a.test.ts", body("", `expect(r.ok).toBe(true);`))).toEqual([]);
  });
  test("ignores comments", () => {
    const source = `test("a", () => {\n  // timeoutMs: 200\n  expect(c).toBe("timeout");\n});`;
    expect(injectedDeadlines("a.test.ts", source)).toEqual([]);
  });
  test("does not treat re.test( as a test case", () => {
    const source = `test("a", () => {\n  re.test(x);\n  run({ timeoutMs: 200 });\n  expect(c).toBe("timeout");\n});`;
    expect(injectedDeadlines("a.test.ts", source)).toEqual([3]);
  });
  test("flags a numeric limit of a real agent probe", () => {
    const source = `test("a", async () => {\n  createModelPools({ probe: createAcpProbe(), probeTimeoutMs: 10_000 });\n});`;
    expect(injectedDeadlines("a.test.ts", source)).toEqual([2]);
  });
  test("flags a numeric limit of a real MCP probe", () => {
    const source = `test("a", async () => {\n  setup({ probe: sdkMcpProbe({ logger }), checkTimeoutMs: 8000 });\n});`;
    expect(injectedDeadlines("a.test.ts", source)).toEqual([2]);
  });
  test("accepts a real probe on manual timers", () => {
    const source = `test("a", async () => {\n  createModelPools({ probe: createAcpProbe({ timers: new ManualTimers() }), probeTimeoutMs: 10_000 });\n});`;
    expect(injectedDeadlines("a.test.ts", source)).toEqual([]);
  });
  test("accepts a limit forwarded to a fake probe", () => {
    const source = `test("a", async () => {\n  createModelPools({ probe: scriptedProbe(), probeTimeoutMs: 1234 });\n});`;
    expect(injectedDeadlines("a.test.ts", source)).toEqual([]);
  });
});

describe("a test.step", () => {
  const source = (...body: string[]) => [`test("a", async () => {`, ...body, `});`].join("\n");
  test("does not start a new test case for a late tracker", () => {
    const text = source(
      `  await screen.navigate("/");`,
      `  await test.step("count", async () => {`,
      `    const t = await trackRemote(context);`,
      `  });`,
    );
    expect(lateRequestListeners("a.check.ts", text)).toEqual([4]);
  });
  test("keeps the ManualTimers of its test case in scope", () => {
    const text = source(
      `  const timers = new ManualTimers();`,
      `  await test.step("probe", () => probe({ timeoutMs: 200 }));`,
      `  expect(code).toBe("timeout");`,
    );
    expect(injectedDeadlines("a.test.ts", text)).toEqual([]);
  });
});

describe("injectedDeadlines through a helper", () => {
  const FUNCTION_HELPER = `async function failure(scenario: Record<string, unknown>, timeoutMs: number) {}`;
  const scan = (helper: string, call: string, assertion: string) =>
    injectedDeadlines(
      "a.test.ts",
      `${helper}\ntest("a", async () => {\n  ${call}\n  ${assertion}\n});`,
    );
  const PROTOCOL_ERROR = `expect(e.code).toBe("protocol-error");`;
  const TIMEOUT = `expect(e.code).toBe("timeout");`;

  test("flags the deadline whatever outcome the test asserts", () => {
    const call = `const e = await failure({ mode: "garbage", close: true }, 500);`;
    expect(scan(FUNCTION_HELPER, call, PROTOCOL_ERROR)).toEqual([3]);
    expect(scan(FUNCTION_HELPER, call, TIMEOUT)).toEqual([3]);
  });
  test("flags an arrow helper with a default deadline", () => {
    const helper = `const failure = async (respond: () => void, timeoutMs = 1000) => {};`;
    const call = `const e = await failure(() => reply(a, b), 30);`;
    expect(scan(helper, call, PROTOCOL_ERROR)).toEqual([3]);
  });
  test("accepts a test case that injects ManualTimers", () => {
    const call = `const e = await failure({ timers: new ManualTimers() }, 500);`;
    expect(scan(FUNCTION_HELPER, call, PROTOCOL_ERROR)).toEqual([]);
  });
  test("ignores numbers in other positions, other functions and methods", () => {
    const helper = `${FUNCTION_HELPER} function rows(count: number) {}`;
    const call = `failure(500, LIMIT_MS); rows(500); api.failure({}, 500);`;
    expect(scan(helper, call, PROTOCOL_ERROR)).toEqual([]);
  });
});

describe("ownWebBuilds", () => {
  test("flags a spawn of the filtered web build", () => {
    const source = `const b = Bun.spawn(["bun", "run", "--filter", "@livespec/web", "build"], {});`;
    expect(ownWebBuilds("a.test.ts", source)).toEqual([1]);
  });
  test("flags the --cwd form and vite build", () => {
    const source = [
      `Bun.spawn(["bun", "run", "--cwd", "apps/web", "build"]);`,
      `spawn(["bunx", "vite", "build"]);`,
    ].join("\n");
    expect(ownWebBuilds("a.test.ts", source)).toEqual([1, 2]);
  });
  test("accepts other spawns and mentions in comments", () => {
    const source = `// Bun.spawn(["bun", "run", "--filter", "@livespec/web", "build"])\nBun.spawn(["./server"]);`;
    expect(ownWebBuilds("a.test.ts", source)).toEqual([]);
  });
});

describe("nestedWebBuilds", () => {
  test("flags a nested task that builds the web app", () => {
    expect(
      nestedWebBuilds("a.test.ts", `Bun.spawnSync(["task", "test:unit", "--", "x"]);`),
    ).toEqual([1]);
  });
  test.each(["e2e", "e2e:technical:replay", "e2e:technical:record"])(
    "flags the task %s, which builds the web app",
    (task) => {
      expect(nestedWebBuilds("a.test.ts", `Bun.spawn(["task", "${task}"]);`)).toEqual([1]);
    },
  );
  test("accepts a file that checks the prepared build first", () => {
    const source = `requirePreparedWebBuild();\nBun.spawnSync(["task", "test:unit"]);`;
    expect(nestedWebBuilds("a.test.ts", source)).toEqual([]);
  });
  test("accepts a task that builds nothing and mentions in comments", () => {
    const source = `Bun.spawn(["task", "lint"]);\n// Bun.spawn(["task", "check"])`;
    expect(nestedWebBuilds("a.test.ts", source)).toEqual([]);
  });
});

describe("gitEnvLeaks", () => {
  test("flags a git spawn that spreads process.env", () => {
    const source = `const p = Bun.spawnSync(["git", ...args], { cwd, env: { ...process.env, ...env } });`;
    expect(gitEnvLeaks("a.test.ts", source)).toEqual([1]);
  });
  test("accepts a spawn that wraps the environment in withoutGitEnv", () => {
    const source = `Bun.spawnSync(["git", ...args], { env: withoutGitEnv({ ...process.env, ...env }) });`;
    expect(gitEnvLeaks("a.test.ts", source)).toEqual([]);
  });
  test("accepts a git spawn without process.env", () => {
    const source = `Bun.spawnSync(["git", "status"], { env });\nBun.spawn(["ls"], { env: { ...process.env } });`;
    expect(gitEnvLeaks("a.test.ts", source)).toEqual([]);
  });
});

describe("lateRequestListeners", () => {
  const scan = (...body: string[]) =>
    lateRequestListeners("a.check.ts", [`test("a", async () => {`, ...body, `});`].join("\n"));

  test.each(["context.trackRequests(x)", "trackRemote(context)"])(
    "flags %s started after a plain navigate",
    (start) => {
      expect(scan(`  await screen.navigate("/");`, `  const t = await ${start};`)).toEqual([3]);
    },
  );
  test("accepts a tracker started before the navigate", () => {
    expect(
      scan(`  const t = await trackRemote(context);`, `  await screen.navigate("/");`),
    ).toEqual([]);
  });
  test("accepts a tracker after openLoaded, also when a navigate came before it", () => {
    expect(
      scan(
        `  await screen.navigate("/");`,
        `  await openLoaded(context, screen, "/x", ["watchX"]);`,
        `  const t = await trackRemote(context);`,
      ),
    ).toEqual([]);
  });
  test("does not carry a navigate into the next test", () => {
    const source = [
      `test("a", async () => {`,
      `  await screen.navigate("/");`,
      `});`,
      `test("b", async () => {`,
      `  const t = await trackRemote(context);`,
      `});`,
    ].join("\n");
    expect(lateRequestListeners("a.check.ts", source)).toEqual([]);
  });
});

describe("hardcodedOrigins", () => {
  test("flags a fixed port, also inside a string", () => {
    const source = `const a = 1;\nawait request.get("http://127.0.0.1:4399/x");`;
    expect(hardcodedOrigins("tests/e2e/a.check.ts", source)).toEqual([2]);
    expect(hardcodedOrigins("tests/journeys/a.journey.ts", source)).toEqual([2]);
  });
  test("accepts a port the run picks", () => {
    const source = "const url = `http://127.0.0.1:${port}/`;";
    expect(hardcodedOrigins("tests/e2e/a.check.ts", source)).toEqual([]);
  });
  test("skips no support file", () => {
    expect(hardcodedOrigins("tests/e2e/support/port.ts", `"127.0.0.1:4399"`)).toEqual([1]);
  });
});

describe("earlyReadyChecks", () => {
  const scan = (...lines: string[]) => earlyReadyChecks("a.ts", lines.join("\n"));
  test("flags a caller's check right after a navigation", () => {
    const checks = ["await ready(screen);", "await opts.ready(screen);"];
    expect(scan("await screen.navigate(path, { waitUntil: 'load' });", ...checks)).toEqual([2, 3]);
    expect(scan("await screen.reload();", ...checks)).toEqual([2, 3]);
  });
  test.each(["whenHydrated(screen)", "openAnswered(context, screen, path, reads)"])(
    "accepts a check after %s",
    (wait) => {
      const source = [`await screen.navigate("/");`, `await ${wait};`, `await ready(screen);`];
      expect(scan(...source)).toEqual([]);
    },
  );
  test("ignores a navigation of another function", () => {
    const source = [
      `beforeEach(async ({ screen }) => {`,
      `  await screen.navigate("/");`,
      `});`,
      `async function shown(screen) {`,
      `  await ready(screen);`,
      `}`,
    ];
    expect(scan(...source)).toEqual([]);
  });
  test("ignores a navigation of an arrow function without braces", () => {
    const arrows = [
      `const go = (s) => s.navigate("/");`,
      `const go = (s) =>\n  s.navigate("/", { waitUntil: "load" });`,
      `const steps = [(s) => s.navigate("/"), (s) => s.reload()];`,
      `const on = { open: (s) => s.navigate("/"), again: (s) => s.reload() };`,
    ];
    const later = [`async function shown(s) {`, `  await ready(s);`, `}`];
    for (const arrow of arrows) expect(scan(arrow, ...later)).toEqual([]);
  });
  test("an arrow function between the navigation and the check hides neither", () => {
    const named = `const named = rows.filter((r) => r.name === "a");`;
    expect(scan(`await screen.navigate("/");`, named, `await ready(screen);`)).toEqual([3]);
    const curried = [`const open = (path) => async (s) => {`, `  await s.navigate(path);`];
    expect(scan(...curried, `  await ready(s);`, `};`)).toEqual([3]);
  });
  test("flags a check in a block inside the function of the navigation", () => {
    const source = [
      `async function open() {`,
      `  await screen.navigate(path);`,
      `  try {`,
      `    await ready(screen);`,
      `  } finally {}`,
      `}`,
    ];
    expect(scan(...source)).toEqual([4]);
  });
  test("known miss: a navigation in a closed block and a returned check", () => {
    const inBlock = [`if (fresh) {`, `  await screen.navigate("/");`, `}`, `await ready(screen);`];
    expect(scan(...inBlock)).toEqual([]);
    expect(scan(`await screen.navigate("/");`, `return ready(screen);`)).toEqual([]);
  });
  test("ignores comments and other calls", () => {
    const source = [
      `await screen.navigate(path);`,
      `// await ready(screen)`,
      `await shown(screen);`,
    ];
    expect(scan(...source)).toEqual([]);
  });
});

describe("droppedPollEffects", () => {
  test("flags a poll that drops a control line when nothing is in flight", () => {
    const source = `setInterval(() => {\n  for (const line of read()) {\n    state.inflight?.finish(line);\n  }\n}, 5);`;
    expect(droppedPollEffects("fake.ts", source)).toEqual([3]);
  });
  test("flags an optional call of a callback", () => {
    expect(droppedPollEffects("fake.ts", `setInterval(() => release?.(), 5);`)).toEqual([1]);
  });
  test("accepts a poll that hands the line to a method that keeps it", () => {
    const source = `setInterval(() => state.finishHeld(read()?.usage ?? {}), 5);`;
    expect(droppedPollEffects("fake.ts", source)).toEqual([]);
  });
  test("ignores optional calls outside a poll, comments and strings", () => {
    const source = `state.inflight?.finish({});\nsetInterval(() => {\n  // a?.b()\n  log("a?.b()");\n}, 5);`;
    expect(droppedPollEffects("fake.ts", source)).toEqual([]);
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

/** Loads a rule's sources; `repoFiles` fails when a pattern matches nothing, so a moved directory cannot silence a rule. */
async function load(
  patterns: readonly string[],
  exclude: (file: string) => boolean = () => false,
): Promise<Source[]> {
  const files = (await repoFiles(patterns)).filter((file) => !exclude(file));
  return Promise.all(
    files.map(async (file) => ({ file, text: await Bun.file(`${ROOT}/${file}`).text() })),
  );
}

function offences(sources: readonly Source[], scan: Scan): Keyed[] {
  return sources.flatMap(({ file, text }) =>
    scan(file, text).map((line) => ({ file, line: trimmedLine(text, line) })),
  );
}

const isTestFile = (file: string) => file.endsWith(".test.ts");

const SHARED_SOURCES = [
  "**/*.test.ts",
  "packages/*/tests/**/*.ts",
  "packages/adapter-bun/test/**/*.ts",
  "tests/**/support/**/*.ts",
];

describe("repository rules", () => {
  test("R1: fakes, seeds and fixtures carry no meaning-carrying timer", async () => {
    const sources = await load(
      [
        "packages/*/tests/**/*.ts",
        "packages/adapter-bun/test/**/*.ts",
        "apps/web/src/lib/features/dev-fixture/**/*.ts",
        "tests/*/support/**/*.ts",
        "tests/support/**/*.ts",
        "e2e/**/*.ts",
      ],
      isTestFile,
    );
    const { unlisted, stale } = reconcile(offences(sources, meaningTimers), TIMER_ALLOWED);
    expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] });
  });

  test("R2: no call to a just-freed port", async () => {
    const sources = await load(SHARED_SOURCES);
    expect(offences(sources, freedPortCalls)).toEqual([]);
  });

  test("R3: no write-then-exec in tests", async () => {
    const sources = await load(SHARED_SOURCES);
    const { unlisted, stale } = reconcile(
      offences(sources, writeThenExec),
      WRITTEN_PROGRAM_ALLOWED,
    );
    expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] });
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

  test("R6: timeout tests inject their deadline or are listed", async () => {
    const sources = await load(["**/*.test.ts"]);
    const { unlisted, stale } = reconcile(offences(sources, injectedDeadlines), DEADLINE_ALLOWED);
    expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] });
  });

  test("R7: tests use the prepared web build", async () => {
    const sources = await load(["tests/**/*.ts"]);
    expect(offences(sources, ownWebBuilds)).toEqual([]);
    expect(offences(sources, nestedWebBuilds)).toEqual([]);
  });

  test("R8: git spawns in tests drop hook variables", async () => {
    const sources = await load([
      "packages/*/tests/**/*.ts",
      "packages/adapter-bun/test/**/*.ts",
      "tests/**/*.ts",
    ]);
    expect(offences(sources, gitEnvLeaks)).toEqual([]);
  });

  test("R9: requests are counted from a loaded page", async () => {
    const sources = await load(["tests/e2e/**/*.check.ts"]);
    expect(offences(sources, lateRequestListeners)).toEqual([]);
  });

  test("R10: a polled control line is never dropped for want of a receiver", async () => {
    const sources = await load([
      "packages/*/tests/**/*.ts",
      "packages/adapter-bun/test/**/*.ts",
      "tests/**/support/**/*.ts",
      "e2e/**/*.ts",
    ]);
    expect(offences(sources, droppedPollEffects)).toEqual([]);
  });

  test("R5: no bare wait or timer in e2e and journey specs", async () => {
    const sources = await load(["tests/e2e/**/*.ts", "tests/journeys/**/*.ts"]);
    expect(offences(sources, bareWaits)).toEqual([]);
  });

  test("R12: browser tests take the app origin from the runner", async () => {
    const sources = await load(["tests/e2e/**/*.ts", "tests/journeys/**/*.ts"]);
    expect(offences(sources, hardcodedOrigins)).toEqual([]);
  });

  test("R13: a caller's readiness check starts from a hydrated page", async () => {
    const sources = await load(["tests/e2e/**/*.ts", "tests/journeys/**/*.ts", "e2e/**/*.ts"]);
    expect(offences(sources, earlyReadyChecks)).toEqual([]);
  });

  test("R11: journeys open a page through openPage", async () => {
    const sources = await load(["tests/journeys/**/*.ts"]);
    expect(offences(sources, bareNavigations)).toEqual([]);
  });

  test("R14: tests in tests/repo run no cargo", async () => {
    const scripts = await load(["scripts/**/*.sh"]);
    const cargoScripts = scripts.filter(({ text }) => callsCargo(text)).map(({ file }) => file);
    expect(cargoScripts).toContain("scripts/release-preflight.sh");
    const sources = await load(["tests/repo/**/*.ts"]);
    const found = offences(sources, (_file, text) => cargoRuns(text, cargoScripts));
    const { unlisted, stale } = reconcile(found, CARGO_ALLOWED);
    expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] });
  });
});
