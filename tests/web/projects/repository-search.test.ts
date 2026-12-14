import { describe, expect, test } from "bun:test";
import { ok, err, domainError, type ForgePort } from "@livespec/contracts";
import { InMemoryForge, ManualClock } from "@livespec/contracts/fakes";
import type { Connection, GiteaForgeFactory, GithubForgeFactory } from "@livespec/forge";
import {
  CACHE_MS,
  createRepositorySearch,
  SEARCH_LIMIT,
} from "../../../apps/web/src/lib/features/projects/server/repository-search.ts";

const REF = "github:github.com:octo";
const connection: Connection = {
  ref: REF,
  forge: "github",
  host: "github.com",
  user: "octo",
  connectedAt: new Date(0),
};

function setup() {
  const clock = new ManualClock(new Date(0));
  const forge = new InMemoryForge({ marker: "m", clock });
  let listings = 0;
  const counted: ForgePort = new Proxy(forge, {
    get(target, prop, receiver) {
      if (prop === "listRepositories") {
        return () => {
          listings += 1;
          return target.listRepositories();
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  const factories = {
    github: { forConnection: () => ok(counted) } satisfies GithubForgeFactory,
    gitea: { forConnection: () => ok(counted) } satisfies GiteaForgeFactory,
  };
  const connections = {
    get: async (ref: string) =>
      ref === REF ? ok(connection) : err(domainError("not-found", "unknown")),
  };
  const search = createRepositorySearch({ connections, factories, clock });
  const add = (name: string, owner = "acme") =>
    forge.addRepository({
      repo: { host: "github.com", owner, name },
      defaultBranch: "main",
      private: false,
    });
  return { search, forge, clock, add, listings: () => listings };
}

const names = async (r: ReturnType<ReturnType<typeof setup>["search"]["search"]>) => {
  const res = await r;
  return res.ok ? res.value.map((x) => `${x.repo.owner}/${x.repo.name}`) : res.error.code;
};

describe("RepositorySearch", () => {
  test("Search narrows the list", async () => {
    const t = setup();
    t.add("api");
    t.add("web");
    expect(await names(t.search.search({ connection: REF, text: "AP" }))).toEqual(["acme/api"]);
    expect(await names(t.search.search({ connection: REF, text: "" }))).toEqual([
      "acme/api",
      "acme/web",
    ]);
  });

  test("Typing does not list again", async () => {
    const t = setup();
    t.add("api");
    await t.search.search({ connection: REF, text: "a" });
    await t.search.search({ connection: REF, text: "ap" });
    expect(t.listings()).toBe(1);
  });

  test("Refresh lists again after invalidate", async () => {
    const t = setup();
    t.add("api");
    await t.search.search({ connection: REF, text: "" });
    t.add("new");
    t.search.invalidate(REF);
    expect(await names(t.search.search({ connection: REF, text: "new" }))).toEqual(["acme/new"]);
    expect(t.listings()).toBe(2);
  });

  test("results are capped at 50", async () => {
    const t = setup();
    for (let i = 0; i < SEARCH_LIMIT + 1; i++) t.add(`r${i}`);
    const res = await t.search.search({ connection: REF, text: "r" });
    expect(res.ok && res.value.length).toBe(SEARCH_LIMIT);
  });

  test("text is matched literally", async () => {
    const t = setup();
    t.add("a.b");
    t.add("axb");
    t.add("(x)");
    expect(await names(t.search.search({ connection: REF, text: "a.b" }))).toEqual(["acme/a.b"]);
    expect(await names(t.search.search({ connection: REF, text: "(" }))).toEqual(["acme/(x)"]);
  });

  test("token failure is reported", async () => {
    const t = setup();
    t.add("api");
    t.forge.failNext("listRepositories", "unauthorized");
    expect(await names(t.search.search({ connection: REF, text: "" }))).toBe("unauthorized");
    expect(await names(t.search.search({ connection: REF, text: "" }))).toEqual(["acme/api"]);
  });

  test("an unknown connection is not-found", async () => {
    const t = setup();
    expect(await names(t.search.search({ connection: "nope", text: "" }))).toBe("not-found");
  });

  test("find returns the cached repository with its default branch", async () => {
    const t = setup();
    t.forge.addRepository({
      repo: { host: "github.com", owner: "acme", name: "api" },
      defaultBranch: "trunk",
      private: false,
    });
    await t.search.search({ connection: REF, text: "" });
    const found = await t.search.find(REF, { owner: "acme", name: "api" });
    expect(found.ok && found.value?.defaultBranch).toBe("trunk");
    expect(t.listings()).toBe(1);
  });

  test("find lists again after the cache expired", async () => {
    const t = setup();
    t.add("api");
    await t.search.search({ connection: REF, text: "" });
    t.clock.advance(CACHE_MS);
    const found = await t.search.find(REF, { owner: "acme", name: "api" });
    expect(found.ok && found.value?.repo.name).toBe("api");
    expect(t.listings()).toBe(2);
  });

  test("find of an unlisted repository is undefined", async () => {
    const t = setup();
    const found = await t.search.find(REF, { owner: "acme", name: "gone" });
    expect(found.ok && found.value).toBeUndefined();
  });

  test("invalidateAll drops every listing", async () => {
    const t = setup();
    t.add("api");
    await t.search.search({ connection: REF, text: "" });
    t.search.invalidateAll();
    await t.search.search({ connection: REF, text: "" });
    expect(t.listings()).toBe(2);
  });
});
