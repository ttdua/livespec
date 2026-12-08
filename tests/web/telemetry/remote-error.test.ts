import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startFakeIngest, type Envelope } from "../../support/fake-ingest.ts";
import { ROOT } from "../../repo/helpers";

setDefaultTimeout(60_000);

const SERVER_OUTPUT = resolve(ROOT, "apps/web/.svelte-kit/output/server");
const LISTENING = /Listening on (http:\/\/127\.0\.0\.1:\d+\/)/;
const TOKEN_URL = /http:\/\/127\.0\.0\.1:\d+\/\?t=([\w-]+)/;
const TRACE_ID = "0123456789abcdef0123456789abcdef";
const PARENT_SPAN = "0123456789abcdef";

let dir = "";

beforeAll(async () => {
  const build = Bun.spawn(["bun", "run", "--filter", "@livespec/web", "build"], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: "production" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    build.exited,
    new Response(build.stdout).text(),
    new Response(build.stderr).text(),
  ]);
  if (code !== 0) console.error(stdout, stderr);
  expect(code).toBe(0);
  dir = await mkdtemp(join(tmpdir(), "livespec-telemetry-"));
  await copyFile(resolve(ROOT, "apps/web/build/server"), join(dir, "server"));
}, 180_000);

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

/**
 * SvelteKit 3 serves a remote function at `/_app/remote/<hash>/<export name>`. The build writes one
 * chunk per remote file, `chunks/remote-<hash>.js`, that re-exports that file's module (it imports
 * `./<file>.remote.js`); the server manifest maps `<hash>` to that chunk. So the hash is read from
 * the chunk that imports `telemetry.remote.js`. A `command` is called with
 * `POST` and JSON `{ "payload": "" }` (empty payload = no argument), and a same-origin `Origin`
 * header (kit rejects cross-site non-GET remote calls). Kit only emits that chunk for `.remote`
 * files in the server graph, which is why `hooks.server.ts` imports `telemetry.remote.ts`.
 */
async function remoteUrl(base: string, file: string, name: string): Promise<URL> {
  const chunks = join(SERVER_OUTPUT, "chunks");
  for (const entry of await readdir(chunks)) {
    const match = /^remote-(\w+)\.js$/.exec(entry);
    if (match && (await readFile(join(chunks, entry), "utf8")).includes(`./${file}.js`)) {
      return new URL(`/_app/remote/${match[1]}/${name}`, base);
    }
  }
  throw new Error(`no remote chunk for ${file}`);
}

function freePort(): number {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const { port } = probe;
  probe.stop(true);
  if (port === undefined) throw new Error("no free port");
  return port;
}

async function waitFor<T>(probe: () => T | undefined, what: string, ms = 10_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const found = probe();
    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(20);
  }
}

type Item = { type: string; payload: Record<string, unknown> };
const itemsOf = (envelopes: Envelope[]): Item[] =>
  envelopes.flatMap((e) =>
    e.items.map((i) => ({
      type: String(i.header.type),
      payload: (i.payload ?? {}) as Record<string, unknown>,
    })),
  );
const traceIdOf = (payload: Record<string, unknown>): unknown =>
  (payload.contexts as { trace?: { trace_id?: string } } | undefined)?.trace?.trace_id;
const tagsOf = (payload: Record<string, unknown>) =>
  (payload.tags ?? {}) as Record<string, unknown>;

test("remote error and request span reach the ingest with the caller's trace", async () => {
  const ingest = await startFakeIngest();
  const data = await mkdtemp(join(tmpdir(), "livespec-data-"));
  const port = freePort();
  const proc = Bun.spawn(["./server", "--no-open", "--port", String(port)], {
    cwd: dir,
    env: {
      PATH: process.env.PATH ?? "",
      LIVESPEC_DATA_DIR: data,
      LIVESPEC_TELEMETRY_DSN: ingest.dsn,
      // adapter-bun assumes an `https` origin by default, so kit's remote same-origin check
      // rejects every POST from `http://127.0.0.1`; pin the real origin (pre-existing gap,
      // https://github.com/ttdua/livespec/issues/77).
      LIVESPEC_ORIGIN: `http://127.0.0.1:${port}`,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = { stdout: "", stderr: "" };
  const drains = (["stdout", "stderr"] as const).map(async (name) => {
    const decoder = new TextDecoder();
    for await (const chunk of proc[name]) out[name] += decoder.decode(chunk, { stream: true });
  });
  try {
    const base = await waitFor(
      () => (proc.exitCode === null ? LISTENING.exec(out.stdout)?.[1] : `exited: ${out.stderr}`),
      "Listening on",
    );
    expect(base).toStartWith("http://");
    const tokenMatch = await waitFor(() => TOKEN_URL.exec(out.stdout) ?? undefined, "token URL");
    const token = tokenMatch[1] ?? "";

    // The first request redeems the token; the 303 carries the session cookie.
    const redirect = await fetch(tokenMatch[0], { redirect: "manual" });
    expect(redirect.status).toBe(303);
    const cookie = (redirect.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

    const response = await fetch(await remoteUrl(base, "telemetry.remote", "raiseTestError"), {
      method: "POST",
      headers: {
        cookie,
        origin: new URL(base).origin,
        "content-type": "application/json",
        "sentry-trace": `${TRACE_ID}-${PARENT_SPAN}-1`,
      },
      body: JSON.stringify({ payload: "" }),
    });
    // Kit answers a failed remote call with 200 and an error body.
    expect(await response.json()).toEqual({
      type: "error",
      error: { status: 500, message: "Internal Error" },
    });

    proc.kill("SIGTERM");
    expect(await proc.exited).toBe(0);
    await Promise.all(drains);

    const envelopes = ingest.envelopes();
    const items = itemsOf(envelopes);
    const error = items.find((i) => i.type === "event");
    const transaction = items.find(
      (i) =>
        i.type === "transaction" &&
        (i.payload.contexts as { trace?: { op?: string } } | undefined)?.trace?.op ===
          "http.server",
    );
    expect(error, `items: ${items.map((i) => i.type).join(",")}\n${out.stderr}`).toBeDefined();
    expect(transaction).toBeDefined();
    expect(traceIdOf(error?.payload ?? {})).toBe(TRACE_ID);
    expect(traceIdOf(transaction?.payload ?? {})).toBe(TRACE_ID);
    expect(tagsOf(error?.payload ?? {}).service).toBe("daemon");
    expect(tagsOf(transaction?.payload ?? {}).service).toBe("daemon");
    expect(token.length).toBeGreaterThan(0);
    for (const envelope of envelopes) expect(envelope.raw).not.toContain(token);
  } finally {
    if (proc.exitCode === null) proc.kill("SIGKILL");
    await proc.exited;
    await ingest.stop();
    await rm(data, { recursive: true, force: true });
  }
});
