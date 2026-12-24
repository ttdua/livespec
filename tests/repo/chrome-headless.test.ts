import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { chromeHeadless } from "../../e2e/chrome-headless.ts";
import { ROOT } from "./helpers";

const binary = resolve(ROOT, "tests/repo/fixtures/chrome-headless/echo-arguments.ts");

test.each([
  ["without extra arguments", []],
  ["with extra arguments", ["--no-sandbox"]],
  ["with blink settings of the caller", ["--blink-settings=imagesEnabled=false"]],
])("the browser is told it has a mouse that hovers, %s", async (_name, args) => {
  const provider = chromeHeadless({ binary, args });
  const context = {
    runId: "run",
    targetName: "technical",
    env: process.env,
    signal: new AbortController().signal,
    log: () => {},
  };
  const lease = await provider.acquire({ ...context, slot: 0, slots: 1 });
  try {
    const started = new URL(lease.cdpEndpoint).searchParams.getAll("arg");
    // Chrome takes the last value of a repeated switch.
    expect(started.findLast((arg) => arg.startsWith("--blink-settings="))).toBe(
      "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
    );
    expect(started).toEqual(expect.arrayContaining(args));
  } finally {
    await provider.release(lease, context);
  }
});
