import { afterEach, describe, expect, spyOn, test, type Mock } from "bun:test";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { isRecord } from "@livespec/contracts";
import { forgeMigrations } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { createTestStore } from "@livespec/store/testing";
import {
  ForgeConnectionsToken,
  GiteaForgeFactoryToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { defined, stubFetch } from "../support/helpers.ts";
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

describe("Gitea forge factory wiring", () => {
  afterEach(async () => {
    spy?.mockRestore();
    spy = undefined;
    for (const dispose of disposers.splice(0)) await dispose();
  });

  test("builds a forge for Gitea and rejects a GitHub connection", async () => {
    const { app, bob, dana } = await setup();
    const factory = app.resolve(GiteaForgeFactoryToken);
    expect(factory.forConnection(dana).ok).toBe(true);
    const r = factory.forConnection(bob);
    expect(!r.ok && r.error.code).toBe("invalid");
  });

  test("createIssue goes through global fetch with the marker and token", async () => {
    const { app, dana } = await setup();
    const stub = stubFetch(
      () =>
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
        ),
    );
    spy = spyOn(globalThis, "fetch").mockImplementation(stub.fetch);
    const forge = app.resolve(GiteaForgeFactoryToken).forConnection(dana);
    if (!forge.ok) throw new Error("expected a forge");
    const r = await forge.value.createIssue(
      { host: "git.example", owner: "acme", name: "app" },
      { title: "T", body: "B" },
    );
    expect(r.ok).toBe(true);
    const req = defined(stub.requests[0], "recorded request");
    expect(req.url).toBe("https://git.example/api/v1/repos/acme/app/issues");
    expect(req.headers.get("authorization")).toBe("token gt_test");
    const sent: unknown = JSON.parse(await req.text());
    const body = isRecord(sent) ? sent.body : undefined;
    if (typeof body !== "string") throw new Error("expected a string body");
    expect(body.startsWith("🤖 Written by the livespec agent on behalf of @dana.")).toBe(true);
  });
});
