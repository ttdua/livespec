import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { formatChip } from "@livespec/references";
import { validateSources, type ShapingSource } from "@livespec/shapings";
import { shapeSources } from "../../src/server/shape-sources.ts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

const delaysOf = (armed: { mock: { calls: readonly (readonly [unknown, number])[] } }) =>
  armed.mock.calls.map(([, ms]) => ms);

const issue = (n: number) => formatChip(`#${n}`, { kind: "issue", id: String(n), version: 1 });
const pull = (n: number) =>
  formatChip(`PR ${n}`, { kind: "pull-request", id: String(n), version: 1 });

async function message(s: OrchestratorTestbed, text: string) {
  const posted = await s.service.postUserMessage({ projectId: P1, text, key: "k1" });
  if (!posted.ok) throw new Error(`post refused: ${posted.error.code}`);
  return posted.value;
}

async function sourcesOf(s: OrchestratorTestbed, text: string): Promise<readonly ShapingSource[]> {
  const read = await shapeSources(s.deps, await message(s, text));
  if (!read.ok) throw new Error(`unexpected ${read.error.code}`);
  // What the Shapings service would accept.
  expect(validateSources(read.value).ok).toBe(true);
  return read.value;
}

async function codeOf(s: OrchestratorTestbed, text: string): Promise<string> {
  const read = await shapeSources(s.deps, await message(s, text));
  return read.ok ? "ok" : read.error.code;
}

const versionOf = (title: string, body: string) =>
  createHash("sha256")
    .update(JSON.stringify([title, body]))
    .digest("hex")
    .slice(0, 16);

describe("sources of a shaped message", () => {
  test("Issue chip becomes a source with its body", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "Per-IP cap", body: "Limit requests per IP" });
    const text = `do ${issue(12)}`;
    expect(await sourcesOf(s, text)).toEqual([
      { kind: "message", messageId: "msg-1", version: "1", content: text },
      {
        kind: "issue",
        number: 12,
        version: versionOf("Per-IP cap", "Limit requests per IP"),
        title: "Per-IP cap",
        content: "Limit requests per IP",
      },
    ]);
  });

  test("sources follow the order of the chips", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "a", body: "" });
    s.forge.setPullRequest(30, { title: "b", body: "" });
    const sources = await sourcesOf(s, `${pull(30)} fixes ${issue(12)}`);
    expect(sources.map((x) => x.kind)).toEqual(["message", "reference", "issue"]);
  });

  test("Pull request chip becomes a reference source", async () => {
    const s = await setup();
    s.forge.setPullRequest(30, { title: "Add cap", body: "Caps requests" });
    const [, source, ...rest] = await sourcesOf(s, `look at ${pull(30)}`);
    expect(rest).toEqual([]);
    expect(source).toEqual({
      kind: "reference",
      ref: "pull-request/30",
      version: versionOf("Add cap", "Caps requests"),
      content: "Add cap\n\nCaps requests",
    });
  });

  test("a pull request without a body has its title as content", async () => {
    const s = await setup();
    s.forge.setPullRequest(30, { title: "Add cap", body: "" });
    const [, source] = await sourcesOf(s, pull(30));
    expect(source?.content).toBe("Add cap");
  });

  test("an issue without a body has no content", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "Per-IP cap", body: "" });
    const [, source] = await sourcesOf(s, issue(12));
    expect(source).not.toHaveProperty("content");
  });

  test("tags are on every source", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "a", body: "b" });
    const read = await shapeSources(s.deps, await message(s, issue(12)), { tags: ["backend"] });
    expect(read.ok && read.value.map((x) => x.tags)).toEqual([["backend"], ["backend"]]);
  });

  test("a repeated chip is read once", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "a", body: "b" });
    const sources = await sourcesOf(s, `${issue(12)} and ${issue(12)}`);
    expect(sources).toHaveLength(2);
    expect(s.forge.reads).toEqual(["issue/12"]);
  });

  test("Long body is cut", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "a", body: "x".repeat(20_001) });
    const [, source] = await sourcesOf(s, issue(12));
    expect(source?.content).toBe(`${"x".repeat(19_999)}…`);
    expect(source?.version).toBe(versionOf("a", "x".repeat(20_001)));
  });

  test("a message of 20 000 emoji is cut to the source bound", async () => {
    const s = await setup();
    const [source] = await sourcesOf(s, "😀".repeat(20_000));
    expect(source?.content).toBe(`${"😀".repeat(9999)}…`);
  });

  test("Message without a chip does not need the forge", async () => {
    const s = await setup();
    const armed = spyOn(s.timers, "setTimeout");
    s.forge.refuse("unavailable");
    expect(await sourcesOf(s, "add rate limits")).toHaveLength(1);
    expect(s.forge.resolutions).toBe(0);
    expect(armed).not.toHaveBeenCalled();
  });
});

describe("forge failures and limits while shaping", () => {
  test("the first failure in chip order is returned", async () => {
    const s = await setup();
    s.forge.setIssue(12, { error: "rate-limited" });
    s.forge.setIssue(15, { error: "unauthorized" });
    expect(await codeOf(s, `${issue(12)} ${issue(15)}`)).toBe("rate-limited");
    expect(s.timers.pending()).toBe(0);
  });

  test("an item the forge does not know is not-found", async () => {
    const s = await setup();
    expect(await codeOf(s, issue(404))).toBe("not-found");
  });

  test("the failure of the project's forge is returned", async () => {
    const s = await setup();
    s.forge.refuse("unauthorized");
    expect(await codeOf(s, issue(12))).toBe("unauthorized");
  });

  test("an unknown forge code becomes unavailable", async () => {
    const s = await setup();
    s.forge.refuse("teapot");
    expect(await codeOf(s, issue(12))).toBe("unavailable");
  });

  test("a failure carries no title or body", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "secret title", body: "secret body" });
    s.forge.setIssue(15, { error: "unavailable" });
    const read = await shapeSources(s.deps, await message(s, `${issue(12)} ${issue(15)}`));
    expect(JSON.stringify(read)).not.toContain("secret");
  });

  test("Too many chips", async () => {
    const s = await setup();
    const chips = Array.from({ length: 21 }, (_, i) => issue(i + 1)).join(" ");
    expect(await codeOf(s, chips)).toBe("invalid-routing");
    expect(s.forge.resolutions).toBe(0);
    expect(s.forge.reads).toEqual([]);
  });

  test("20 chips are read", async () => {
    const s = await setup();
    for (let n = 1; n <= 20; n += 1) s.forge.setIssue(n, { title: "t", body: "" });
    const chips = Array.from({ length: 20 }, (_, i) => issue(i + 1)).join(" ");
    expect(await sourcesOf(s, chips)).toHaveLength(21);
  });

  test("a forge that never answers is unavailable after 10 seconds", async () => {
    const s = await setup();
    s.forge.setIssue(12, "never");
    s.forge.setIssue(15, { title: "t", body: "" });
    const armed = spyOn(s.timers, "setTimeout");
    const read = codeOf(s, `${issue(12)} ${issue(15)}`);
    await s.forge.hung;
    expect(delaysOf(armed)).toEqual([10_000]);
    s.timers.runPending();
    expect(await read).toBe("unavailable");
  });

  test("the timer is cleared once the reads settle", async () => {
    const s = await setup();
    s.forge.setIssue(12, { title: "t", body: "" });
    const armed = spyOn(s.timers, "setTimeout");
    await sourcesOf(s, issue(12));
    expect(delaysOf(armed)).toEqual([10_000]);
    expect(s.timers.pending()).toBe(0);
  });
});

describe("sources of a message with named issues", () => {
  const TEXT = `fix ${issue(12)} like ${issue(7)}`;
  const read = async (issues: readonly number[] | undefined) => {
    const s = await setup();
    s.forge.setIssue(12, { title: "Per-IP cap", body: "Limit per IP" });
    s.forge.setIssue(7, { title: "Per-user cap", body: "" });
    const sources = await shapeSources(
      s.deps,
      await message(s, TEXT),
      issues === undefined ? {} : { issues },
    );
    if (!sources.ok) throw new Error(`unexpected ${sources.error.code}`);
    expect(validateSources(sources.value).ok).toBe(true);
    return sources.value.slice(1);
  };
  const reference = (n: number, title: string, body: string): ShapingSource => ({
    kind: "reference",
    ref: `issue/${n}`,
    version: versionOf(title, body),
    content: body === "" ? title : `${title}\n\n${body}`,
  });

  test("Issue named for comparison is a reference", async () => {
    const [named, other] = await read([12]);
    expect(named).toMatchObject({ kind: "issue", number: 12 });
    expect(other).toEqual(reference(7, "Per-user cap", ""));
  });

  test("an empty list makes every issue chip a reference", async () => {
    expect(await read([])).toEqual([
      reference(12, "Per-IP cap", "Limit per IP"),
      reference(7, "Per-user cap", ""),
    ]);
  });

  test("without a list every issue chip is an issue source", async () => {
    expect((await read(undefined)).map((x) => x.kind)).toEqual(["issue", "issue"]);
  });
});
