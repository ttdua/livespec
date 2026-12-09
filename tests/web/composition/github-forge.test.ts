import { afterEach, describe, expect, spyOn, test, type Mock } from "bun:test";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { forgeMigrations } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { createTestStore } from "@livespec/store/testing";
import {
  ForgeConnectionsToken,
  GithubForgeFactoryToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { verifyFakes } from "./verify-fakes.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";

const disposers: Array<() => PromiseLike<void>> = [];
let spy: Mock<typeof fetch> | undefined;

async function setup() {
  const ts = await createTestStore<AppDatabase>({ modules: [forgeMigrations] });
  const forge = fakeForgeAdapters();
  forge.gh.setAccounts([{ host: "github.com", user: "bob" }]);
  forge.gh.setToken("github.com", "bob", "ghp_test");
  forge.tea.set([{ name: "work", url: "https://git.example", user: "dana", token: "gt_test" }]);
  const app = wireApp({
    bus: new InMemoryEventBus(),
    store: ts.db,
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
    logger: noopLogger,
    tracer: noopTracer,
    forge,
    git: new InMemoryGit(),
    ...verifyFakes(),
    skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
  });
  const connections = app.resolve(ForgeConnectionsToken);
  const bob = await connections.connect("github:github.com:bob");
  const dana = await connections.connect("gitea:git.example:work");
  if (!bob.ok || !dana.ok) throw new Error("connect failed");
  disposers.push(
    () => app.dispose(),
    () => ts[Symbol.asyncDispose](),
  );
  return { app, bob: bob.value, dana: dana.value };
}

describe("GitHub forge factory wiring", () => {
  afterEach(async () => {
    spy?.mockRestore();
    spy = undefined;
    for (const dispose of disposers.splice(0)) await dispose();
  });

  test("builds a forge for GitHub and rejects a Gitea connection", async () => {
    const { app, bob, dana } = await setup();
    const factory = app.resolve(GithubForgeFactoryToken);
    expect(factory.forConnection(bob).ok).toBe(true);
    const r = factory.forConnection(dana);
    expect(!r.ok && r.error.code).toBe("invalid");
  });

  test("createIssue goes through global fetch with the marker and bearer token", async () => {
    const { app, bob } = await setup();
    spy = spyOn(globalThis, "fetch").mockImplementation(
      (async () =>
        new Response(
          JSON.stringify({
            number: 1,
            title: "T",
            body: "",
            state: "open",
            labels: [],
            html_url: "u",
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        )) as unknown as typeof fetch,
    );
    const forge = app.resolve(GithubForgeFactoryToken).forConnection(bob);
    if (!forge.ok) throw new Error("expected a forge");
    const r = await forge.value.createIssue(
      { host: "github.com", owner: "acme", name: "app" },
      { title: "T", body: "B" },
    );
    expect(r.ok).toBe(true);
    const [input, init] = spy.mock.calls[0] as [unknown, RequestInit | undefined];
    const req = input instanceof Request ? input : new Request(input as string, init);
    expect(req.headers.get("authorization")).toBe("Bearer ghp_test");
    const body = JSON.parse(await req.text()).body as string;
    expect(body.startsWith("🤖 Written by the livespec agent on behalf of @bob.")).toBe(true);
  });
});
