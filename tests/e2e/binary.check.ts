import { test as webTest } from "@e2e-dev/web";
import { expect } from "e2e";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { kitHash } from "../../apps/web/remote-files-plugin.ts";
import { whenLoaded } from "../../e2e/pending.ts";

const SERVER = resolve(import.meta.dirname, "../../apps/web/build/server");
const FIXTURE_REMOTE = "src/lib/features/dev-fixture/remote/fixture.remote.ts";
const LISTENING = /Listening on (http:\/\/127\.0\.0\.1:\d+\/)/;

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() =>
        typeof address === "object" && address !== null
          ? done(address.port)
          : fail(new Error("probe server has no TCP address")),
      );
    });
  });
}

interface Binary {
  url: string;
  /** Opens `path` of the binary on the test's screen. */
  open: (path: string) => Promise<void>;
}

interface BinaryFixtures {
  /** Starts the built binary with `env` on a free port. Call once. */
  startBinary: (env: Record<string, string>) => Promise<Binary>;
}

// A body that times out is abandoned, not cancelled: only a fixture teardown is sure to run.
const test = webTest.extend<BinaryFixtures>({
  startBinary: async ({ screen }, use) => {
    if (!existsSync(SERVER)) throw new Error("run task build:web first");
    const dir = await mkdtemp(join(tmpdir(), "livespec-binary-e2e-"));
    const running: { proc: ChildProcess; closed: Promise<unknown> }[] = [];
    try {
      const binary = join(dir, "server");
      await copyFile(SERVER, binary);
      const port = await freePort();
      await use(async (env) => {
        const proc = spawn(binary, ["--no-open", "--port", String(port)], {
          cwd: dir,
          env: {
            PATH: process.env.PATH ?? "",
            TMPDIR: tmpdir(),
            LIVESPEC_DATA_DIR: join(dir, "data"),
            ...env,
          },
        });
        running.push({ proc, closed: new Promise((done) => proc.once("close", done)) });
        let out = "";
        proc.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
        proc.stderr.on("data", (chunk: Buffer) => (out += chunk.toString()));
        await expect
          .poll(() => (proc.exitCode === null ? LISTENING.test(out) : `exited:\n${out}`), {
            message: "binary prints its listening url",
            timeout: 15_000,
          })
          .toBe(true);
        const [, url = ""] = LISTENING.exec(out) ?? [];
        return { url, open: (path) => screen.navigate(new URL(path, url).href) };
      });
    } finally {
      for (const { proc, closed } of running) {
        proc.kill("SIGKILL");
        await closed;
      }
      await rm(dir, { recursive: true, force: true });
    }
  },
});

test("built binary has no fixture kind", async ({ screen, startBinary }) => {
  const binary = await startBinary({});
  await binary.open("?d=fixture:a");
  const dialog = screen.getByRole("dialog");
  await expect(dialog.getByText("Not found", { exact: false })).toBeVisible();
  await expect(screen.locator("p.text-muted-foreground", { within: dialog })).toHaveText(
    "fixture: a",
  );
});

test("built binary serves no settings fixture and lists no fixture server", async ({
  request,
  screen,
  startBinary,
}) => {
  const binary = await startBinary({});
  const seeded = await request.post(
    new URL(`/_app/remote/${kitHash(FIXTURE_REMOTE)}/seedSettings`, binary.url).href,
    { json: { payload: "" }, headers: { origin: new URL(binary.url).origin } },
  );
  expect(seeded.status).toBe(404);
  await binary.open("/settings?tab=mcp");
  await whenLoaded(screen);
  await expect(screen.getByText("No servers yet.")).toBeVisible();
  await expect(screen.getByLabel("docs", { exact: true })).toHaveCount(0);
});

test("a value set by the environment is read-only", async ({ screen, startBinary }) => {
  const binary = await startBinary({ LIVESPEC_LOG_LEVEL: "debug" });
  await binary.open("/settings?tab=app");
  await whenLoaded(screen);
  const level = screen.getByLabel("Log level");
  await expect(level).toBeDisabled();
  await expect(level).toHaveValue("debug");
  await expect(screen.getByText("Set by environment", { exact: false })).toBeVisible();
});
