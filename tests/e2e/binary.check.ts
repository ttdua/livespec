import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { spawn } from "node:child_process";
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

/** Starts the built binary with `env` on a free port, runs `body` with its base URL, then removes it. */
async function withBinary(env: Record<string, string>, body: (base: string) => Promise<void>) {
  if (!existsSync(SERVER)) throw new Error("run task build:web first");
  const dir = await mkdtemp(join(tmpdir(), "livespec-binary-e2e-"));
  const binary = join(dir, "server");
  await copyFile(SERVER, binary);
  const proc = spawn(binary, ["--no-open", "--port", String(await freePort())], {
    cwd: dir,
    env: {
      PATH: process.env.PATH ?? "",
      TMPDIR: tmpdir(),
      LIVESPEC_DATA_DIR: join(dir, "data"),
      ...env,
    },
  });
  const closed = new Promise((done) => proc.once("close", done));
  try {
    let out = "";
    proc.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => (out += chunk.toString()));
    await expect
      .poll(() => (proc.exitCode === null ? LISTENING.test(out) : `exited:\n${out}`), {
        message: "binary prints its listening url",
        timeout: 15_000,
      })
      .toBe(true);
    const [, base] = LISTENING.exec(out) ?? [];
    await body(base ?? "");
  } finally {
    proc.kill("SIGKILL");
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
}

test("built binary has no fixture kind", async ({ screen }) => {
  await withBinary({}, async (base) => {
    await screen.navigate(`${base}?d=fixture:a`);
    const dialog = screen.getByRole("dialog");
    await expect(dialog.getByText("Not found", { exact: false })).toBeVisible();
    await expect(screen.locator("p.text-muted-foreground", { within: dialog })).toHaveText(
      "fixture: a",
    );
  });
});

test("built binary serves no settings fixture and lists no fixture server", async ({
  request,
  screen,
}) => {
  await withBinary({}, async (base) => {
    const seeded = await request.post(
      new URL(`/_app/remote/${kitHash(FIXTURE_REMOTE)}/seedSettings`, base).href,
      { json: { payload: "" }, headers: { origin: new URL(base).origin } },
    );
    expect(seeded.status).toBe(404);
    await screen.navigate(new URL("/settings?tab=mcp", base).href);
    await whenLoaded(screen);
    await expect(screen.getByText("No servers yet.")).toBeVisible();
    await expect(screen.getByLabel("docs", { exact: true })).toHaveCount(0);
  });
});

test("a value set by the environment is read-only", async ({ screen }) => {
  await withBinary({ LIVESPEC_LOG_LEVEL: "debug" }, async (base) => {
    await screen.navigate(new URL("/settings?tab=app", base).href);
    await whenLoaded(screen);
    const level = screen.getByLabel("Log level");
    await expect(level).toBeDisabled();
    await expect(level).toHaveValue("debug");
    await expect(screen.getByText("Set by environment", { exact: false })).toBeVisible();
  });
});
