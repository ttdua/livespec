import { describe, expect, test } from "bun:test";
import { ok } from "@livespec/contracts";
import { ManualClock, noopLogger } from "@livespec/contracts/fakes";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import { createGiteaForge } from "../../src/gitea/forge.ts";
import { connection, MARKER, NOW, recordingTracer, REPO, setup, urlOf } from "./forge-test-kit.ts";

const issue = (number: number, extra: Record<string, unknown> = {}) => ({
  number,
  title: `Item ${number}`,
  body: `Body ${number}`,
  state: "open",
  labels: [],
  html_url: `https://git.example:3000/acme/app/issues/${number}`,
  ...extra,
});

const answerOf = (number: number) => ({ status: 200, body: issue(number) });
const notFound = { status: 404, body: { message: "not found" } };
const repository = { status: 200, body: { name: "app" } };
const pathsOf = (requests: readonly { url: string }[]) =>
  requests.map((r) => urlOf(r.url).pathname);
const range = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

const numberOf = (url: string) => Number(url.split("/").at(-1));

const forgeOver = (answer: (url: string) => Promise<Response>) =>
  createGiteaForge({
    connection,
    marker: MARKER,
    tokens: { token: async () => ok("t1"), fresh: async () => ok("t1"), clear() {} },
    knownTokens: createKnownTokens(),
    clock: new ManualClock(NOW),
    logger: noopLogger,
    tracer: recordingTracer(),
    fetch: async (input) => answer(input instanceof Request ? input.url : String(input)),
  });

describe("Gitea getItems", () => {
  test("One request per item", async () => {
    const pull = issue(30, { pull_request: { merged: true }, state: "closed" });
    const { forge, requests, tracer } = setup([answerOf(12), { status: 200, body: pull }]);
    const read = await forge.getItems(REPO, [12, 30, 12]);
    expect(pathsOf(requests)).toEqual([
      "/api/v1/repos/acme/app/issues/12",
      "/api/v1/repos/acme/app/issues/30",
    ]);
    expect(read.ok && read.value.map((i) => [i.number, i.kind, i.state, i.body])).toEqual([
      [12, "issue", "open", "Body 12"],
      [30, "pull-request", "merged", "Body 30"],
    ]);
    expect(tracer.spans.map((s) => s.name)).toEqual(["forge.gitea.getItems"]);
  });

  test("a null body becomes empty", async () => {
    const { forge } = setup([{ status: 200, body: issue(12, { body: null }) }]);
    const read = await forge.getItems(REPO, [12]);
    expect(read.ok && read.value[0]?.body).toBe("");
  });

  test("no numbers send no request", async () => {
    const { forge, requests } = setup([]);
    const read = await forge.getItems(REPO, []);
    expect(read.ok && read.value).toEqual([]);
    expect(requests).toEqual([]);
  });

  test("Unknown number", async () => {
    const { forge, requests } = setup([answerOf(12), notFound, notFound, repository]);
    const read = await forge.getItems(REPO, [12, 998, 999]);
    expect(read.ok && read.value.map((i) => i.number)).toEqual([12]);
    expect(pathsOf(requests).filter((p) => p === "/api/v1/repos/acme/app")).toHaveLength(1);
    expect(requests).toHaveLength(4);
  });

  test("Lost repository", async () => {
    const { forge } = setup([notFound, notFound]);
    const read = await forge.getItems(REPO, [12]);
    expect(!read.ok && read.error.code).toBe("not-found");
  });

  test("any other failed request fails the call", async () => {
    const { forge } = setup([answerOf(12), { status: 500, body: { message: "boom" } }]);
    const read = await forge.getItems(REPO, [12, 30]);
    expect(!read.ok && read.error.code).toBe("unavailable");
  });

  test("sends no request after the first failed one", async () => {
    const held = Promise.withResolvers<void>();
    let sentCount = 0;
    const forge = forgeOver(async (url) => {
      sentCount += 1;
      if (sentCount === 1) return Response.json({ message: "boom" }, { status: 500 });
      await held.promise;
      return Response.json(issue(numberOf(url)));
    });
    const reading = forge.getItems(REPO, range(12));
    await new Promise((done) => setImmediate(done));
    expect(sentCount).toBe(5);
    held.resolve();
    const read = await reading;
    expect(!read.ok && read.error.code).toBe("unavailable");
    expect(sentCount).toBe(5);
  });

  test("Requests in flight are limited", async () => {
    let open = 0;
    let most = 0;
    const forge = forgeOver(async (url) => {
      most = Math.max(most, ++open);
      await Bun.sleep(1);
      open -= 1;
      return Response.json(issue(numberOf(url)));
    });
    const read = await forge.getItems(REPO, range(12));
    expect(read.ok && read.value.map((i) => i.number)).toEqual(range(12));
    expect(most).toBe(5);
  });
});
