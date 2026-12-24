import { describe, expect, test } from "bun:test";
import type { ForgeItem } from "@livespec/contracts";
import { REPO, setup } from "./forge-test-kit.ts";

const node = (number: number, extra: Record<string, unknown> = {}) => ({
  __typename: "Issue",
  number,
  title: `Item ${number}`,
  body: `Body ${number}`,
  state: "OPEN",
  url: `https://github.com/acme/app/issues/${number}`,
  ...extra,
});

const found = (numbers: readonly number[]) => ({
  status: 200,
  body: { data: { repository: Object.fromEntries(numbers.map((n) => [`n${n}`, node(n)])) } },
});

const failed = (error: Record<string, unknown>, data: unknown = null) => ({
  status: 200,
  body: { data, errors: [{ message: "no", ...error }] },
});

const range = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

const sent = (body: string | undefined) =>
  JSON.parse(body ?? "") as { query: string; variables: Record<string, unknown> };

const numbersOf = (items: readonly ForgeItem[]) => items.map((i) => i.number);

async function codeOfRead(answer: ReturnType<typeof failed>) {
  const { forge, requests } = setup([answer]);
  const read = await forge.getItems(REPO, [12]);
  expect(requests.length).toBe(1);
  return read.ok ? "ok" : read.error.code;
}

describe("GitHub getItems", () => {
  test("Many items in one request", async () => {
    const { forge, requests, tracer } = setup([found(range(50))]);
    const read = await forge.getItems(REPO, range(50));
    expect(read.ok && read.value.length).toBe(50);
    expect(requests.map((r) => [r.method, r.url, r.redirect])).toEqual([
      ["POST", "https://api.github.com/graphql", "error"],
    ]);
    const { query, variables } = sent(requests[0]?.body);
    expect(variables).toEqual({ owner: "acme", name: "app" });
    expect(query).toContain("n50: issueOrPullRequest(number: 50)");
    expect(query).not.toContain("comments");
    expect(tracer.spans.map((s) => s.name)).toEqual(["forge.github.getItems"]);
  });

  test("More than 50 items", async () => {
    const { forge, requests } = setup([found(range(50)), found([51])]);
    const read = await forge.getItems(REPO, [...range(51), 1]);
    expect(read.ok && numbersOf(read.value)).toEqual(range(51));
    expect(requests.length).toBe(2);
    expect(sent(requests[1]?.body).query).toContain("n51: ");
    expect(sent(requests[1]?.body).query).not.toContain("n1: ");
  });

  test("no numbers send no request", async () => {
    const { forge, requests } = setup([]);
    const read = await forge.getItems(REPO, []);
    expect(read.ok && read.value).toEqual([]);
    expect(requests).toEqual([]);
  });

  test("stops at the first failed request", async () => {
    const { forge, requests } = setup([failed({ type: "SOMETHING" }), found([51])]);
    const read = await forge.getItems(REPO, range(51));
    expect(read.ok).toBe(false);
    expect(requests.length).toBe(1);
  });

  test("Unknown number next to known ones", async () => {
    const pull = { __typename: "PullRequest", state: "MERGED" };
    const { forge } = setup([
      failed(
        { type: "NOT_FOUND", path: ["repository", "n999"] },
        {
          repository: {
            n12: node(12, { state: "CLOSED" }),
            n30: node(30, pull),
            n999: null,
          },
        },
      ),
    ]);
    const read = await forge.getItems(REPO, [12, 30, 999]);
    expect(read.ok && read.value).toEqual([
      {
        number: 12,
        kind: "issue",
        title: "Item 12",
        body: "Body 12",
        state: "closed",
        url: "https://github.com/acme/app/issues/12",
      },
      {
        number: 30,
        kind: "pull-request",
        title: "Item 30",
        body: "Body 30",
        state: "merged",
        url: "https://github.com/acme/app/issues/30",
      },
    ]);
  });

  test("GraphQL rate limit", async () => {
    for (const type of ["RATE_LIMITED", "RATE_LIMIT"]) {
      expect(await codeOfRead(failed({ type }))).toBe("rate-limited");
    }
  });

  test("Repository not found", async () => {
    const answer = failed({ type: "NOT_FOUND", path: ["repository"] }, { repository: null });
    expect(await codeOfRead(answer)).toBe("not-found");
  });

  test("Other GraphQL errors", async () => {
    expect(await codeOfRead(failed({ type: "FORBIDDEN" }))).toBe("unauthorized");
    expect(await codeOfRead(failed({ type: "INSUFFICIENT_SCOPES" }))).toBe("unauthorized");
    expect(await codeOfRead(failed({ type: "SOMETHING" }))).toBe("unavailable");
    expect(await codeOfRead(failed({}))).toBe("unavailable");
  });

  test("the failure names the error type and never GitHub's message", async () => {
    const messageOf = async (error: Record<string, unknown>) => {
      const { forge } = setup([failed({ message: "private repo acme/secret", ...error })]);
      const read = await forge.getItems(REPO, [12]);
      return read.ok ? "ok" : read.error.message;
    };
    expect(await messageOf({ type: "FORBIDDEN" })).toBe(
      "GitHub getItems answered a GraphQL error of type FORBIDDEN",
    );
    expect(await messageOf({})).toBe("GitHub getItems answered a GraphQL error");
  });

  test("an unknown number next to a forbidden one is unauthorized", async () => {
    const { forge } = setup([
      {
        status: 200,
        body: {
          data: { repository: { n12: null, n999: null } },
          errors: [
            { type: "NOT_FOUND", path: ["repository", "n999"] },
            { type: "FORBIDDEN", path: ["repository", "n12"] },
          ],
        },
      },
    ]);
    const read = await forge.getItems(REPO, [999, 12]);
    expect(!read.ok && read.error.code).toBe("unauthorized");
  });

  test("an answer without a repository and without an error is unavailable", async () => {
    expect(await codeOfRead({ status: 200, body: { data: null, errors: [] } })).toBe("unavailable");
  });

  test("GitHub Enterprise endpoint", async () => {
    const { forge, requests } = setup([found([12])], { host: "ghe.example" });
    await forge.getItems({ ...REPO, host: "ghe.example" }, [12]);
    expect(requests.map((r) => r.url)).toEqual(["https://ghe.example/api/graphql"]);
  });

  test("a 401 is retried once with a fresh token", async () => {
    const { forge, requests } = setup([{ status: 401 }, found([12])], { freshToken: "t2" });
    const read = await forge.getItems(REPO, [12]);
    expect(read.ok && numbersOf(read.value)).toEqual([12]);
    expect(requests.map((r) => r.headers["authorization"])).toEqual(["Bearer t1", "Bearer t2"]);
  });
});
