import { afterAll, test } from "bun:test";
import { describeForgeContract } from "@livespec/contracts/testing";
import { noopLogger, noopTracer, systemClock } from "@livespec/contracts/system";
import type { RepoRef } from "@livespec/contracts";
import { createGhCli } from "../adapters/gh-cli.ts";
import type { Connection } from "../domain/account.ts";
import { createKnownTokens } from "../domain/known-tokens.ts";
import { markerLine } from "../domain/marker.ts";
import { createTokenSource, type TokenSource } from "../services/token-source.ts";
import { FakeTeaLogins } from "../testing.ts";
import {
  loadCassette,
  recordingFetch,
  replayFetch,
  saveCassette,
  type Cassette,
} from "../../test/github/cassette.ts";
import { createSandbox, fixtureMode } from "../../test/github/sandbox.ts";
import { ok } from "@livespec/contracts";
import { createGithubForge } from "./forge.ts";
import { createGithubHttp, type FetchFn } from "./http.ts";

const FIXTURES = new URL("../../test/fixtures/github/", import.meta.url).pathname;
const CASSETTE = `${FIXTURES}contract.json`;
const CASSETTE_TMP = `${CASSETTE}.tmp`;
const BASE_BRANCH = "main";

type Harness = {
  readonly fetch: FetchFn;
  readonly tokens: TokenSource;
  readonly meta: Cassette["meta"];
  readonly knownTokens: ReturnType<typeof createKnownTokens>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly after?: () => Promise<void>;
};

function recordHarness(mode: Extract<ReturnType<typeof fixtureMode>, { kind: "record" }>): Harness {
  const knownTokens = createKnownTokens();
  const tokens = createTokenSource({
    gh: createGhCli({ knownTokens }),
    tea: new FakeTeaLogins(),
    clock: systemClock,
    logger: noopLogger,
    knownTokens,
  });
  const meta: Cassette["meta"] = {
    repo: `${mode.owner}/${mode.name}`,
    host: mode.host,
    user: mode.user,
    runId: Date.now().toString(36),
    baseBranch: BASE_BRANCH,
  };
  const recorder = recordingFetch(globalThis.fetch, meta, () => knownTokens.list(), {
    settleWritesMs: 3000,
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

function replayHarness(cassette: Cassette): Harness {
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

async function openHarness(): Promise<Harness | undefined> {
  const mode = fixtureMode(process.env);
  if (mode.kind === "record") return recordHarness(mode);
  if (!(await Bun.file(CASSETTE).exists())) return undefined;
  return replayHarness(await loadCassette(CASSETTE));
}

const harness = await openHarness();

if (harness === undefined) {
  // Until contract.json is recorded and committed there is nothing to replay; once committed the
  // contract always runs. fixture-scan.test.ts tracks the missing cassette as a todo.
  test.skip("GitHub ForgePort contract: no recorded cassette (run the record command)", () => {});
} else {
  const { meta } = harness;
  const repo: RepoRef = {
    host: meta.host,
    owner: meta.repo.split("/")[0] ?? "",
    name: meta.repo.split("/")[1] ?? "",
  };
  const connection: Connection = {
    ref: `github:${meta.host}:${meta.user}`,
    forge: "github",
    host: meta.host,
    user: meta.user,
    connectedAt: new Date(0),
  };
  const marker = markerLine({ user: meta.user });
  const http = createGithubHttp({
    connection,
    tokens: harness.tokens,
    knownTokens: harness.knownTokens,
    clock: systemClock,
    logger: noopLogger,
    fetch: harness.fetch,
    sleep: harness.sleep,
  });
  const sandbox = createSandbox({
    http,
    repo,
    baseBranch: meta.baseBranch,
    runId: meta.runId,
  });
  // One shared forge per file, so FIFO replay order follows test order.
  const forge = createGithubForge({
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
    "GitHub",
    async () => ({
      forge,
      repo,
      marker,
      headBranch: await sandbox.nextHeadBranch(),
      baseBranch: meta.baseBranch,
      // Equal in both modes, so the search poll count is the same.
      settleMs: 60_000,
    }),
    { searchTimeoutMs: 90_000 },
  );
}
