import { afterAll } from "bun:test";
import * as v from "valibot";
import { describeForgeContract } from "@livespec/contracts/testing";
import { noopLogger, noopTracer, systemClock } from "@livespec/contracts/system";
import { ok, type RepoRef } from "@livespec/contracts";
import type { Connection } from "../../src/domain/account.ts";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import { markerLine } from "../../src/domain/marker.ts";
import type { TokenSource } from "../../src/services/token-source.ts";
import {
  loadCassette,
  recordingFetch,
  replayFetch,
  saveCassette,
  type Cassette,
  CassetteMetaSchema,
} from "../support/cassette.ts";
import { createGiteaSandbox, giteaFixtureMode, giteaHygiene } from "./sandbox.ts";
import type { FetchFn } from "../../src/rest/fetch.ts";
import { createGiteaForge } from "../../src/gitea/forge.ts";
import { createGiteaHttp } from "../../src/gitea/http.ts";

const FIXTURES = new URL("../fixtures/gitea/", import.meta.url).pathname;
const CASSETTE = `${FIXTURES}contract.json`;
const CASSETTE_TMP = `${CASSETTE}.tmp`;
const BASE_BRANCH = "main";

const GiteaMetaSchema = v.object({ ...CassetteMetaSchema.entries, baseUrl: v.string() });
type GiteaMeta = v.InferOutput<typeof GiteaMetaSchema>;

type Harness = {
  readonly fetch: FetchFn;
  readonly tokens: TokenSource;
  readonly meta: GiteaMeta;
  readonly knownTokens: ReturnType<typeof createKnownTokens>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly after?: () => Promise<void>;
};

function recordHarness(
  mode: Extract<ReturnType<typeof giteaFixtureMode>, { kind: "record" }>,
): Harness {
  const knownTokens = createKnownTokens();
  knownTokens.add(mode.token);
  const tokens: TokenSource = {
    token: async () => ok(mode.token),
    fresh: async () => ok(mode.token),
    clear() {},
  };
  const meta: GiteaMeta = {
    baseUrl: mode.baseUrl,
    repo: `${mode.owner}/${mode.name}`,
    host: mode.host,
    user: mode.user,
    runId: Date.now().toString(36),
    baseBranch: BASE_BRANCH,
  };
  const recorder = recordingFetch(globalThis.fetch, {
    meta,
    tokens: () => knownTokens.list(),
    hygiene: giteaHygiene(meta.repo),
    settleWritesMs: 2000,
  });
  return {
    fetch: recorder.fetch,
    tokens,
    meta,
    knownTokens,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    // bun:test hooks cannot see test results: the record command promotes the .tmp after a green run.
    after: () => saveCassette(CASSETTE_TMP, recorder.cassette()),
  };
}

function replayHarness(cassette: Cassette<GiteaMeta>): Harness {
  return {
    fetch: replayFetch(cassette),
    tokens: {
      token: async () => ok("replay-token"),
      fresh: async () => ok("replay-token"),
      clear() {},
    },
    meta: cassette.meta,
    knownTokens: createKnownTokens(),
    sleep: async () => {},
  };
}

async function openHarness(): Promise<Harness> {
  const mode = giteaFixtureMode(process.env);
  if (mode.kind === "record") return recordHarness(mode);
  return replayHarness(await loadCassette(CASSETTE, GiteaMetaSchema));
}

const harness = await openHarness();

{
  const { meta } = harness;
  const repo: RepoRef = {
    host: meta.host,
    owner: meta.repo.split("/")[0] ?? "",
    name: meta.repo.split("/")[1] ?? "",
  };
  const connection: Connection = {
    ref: `gitea:${meta.host}:livespec`,
    forge: "gitea",
    host: meta.host,
    user: meta.user,
    teaLogin: "livespec",
    baseUrl: meta.baseUrl,
    connectedAt: new Date(0),
  };
  const marker = markerLine({ user: meta.user });
  const http = createGiteaHttp({
    connection,
    tokens: harness.tokens,
    knownTokens: harness.knownTokens,
    clock: systemClock,
    logger: noopLogger,
    fetch: harness.fetch,
    sleep: harness.sleep,
  });
  const sandbox = createGiteaSandbox({
    http,
    repo,
    baseBranch: meta.baseBranch,
    runId: meta.runId,
  });
  // One shared forge per file, so FIFO replay order follows test order.
  const forge = createGiteaForge({
    connection,
    marker,
    tokens: harness.tokens,
    knownTokens: harness.knownTokens,
    clock: systemClock,
    logger: noopLogger,
    tracer: noopTracer,
    fetch: harness.fetch,
    sleep: harness.sleep,
  });
  const after = harness.after;
  if (after !== undefined) afterAll(after);

  describeForgeContract(
    "Gitea",
    async () => ({
      forge,
      repo,
      marker,
      headBranch: await sandbox.nextHeadBranch(),
      baseBranch: meta.baseBranch,
      // Equal in both modes, so the search poll count is the same.
      settleMs: 30_000,
    }),
    { searchTimeoutMs: 60_000, pushToHeadBranch: (s) => sandbox.pushTo(s.headBranch) },
  );
}
