import { expect, test } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { kitHash } from "../../apps/web/remote-files-plugin.ts";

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
  if (!existsSync(SERVER)) throw new Error("run bun run build first");
  const dir = await mkdtemp(join(tmpdir(), "livespec-binary-e2e-"));
  const binary = join(dir, "server");
  await copyFile(SERVER, binary);
  const proc = spawn(binary, ["--no-open", "--port", String(await freePort())], {
    cwd: dir,
    env: { PATH: process.env.PATH ?? "", LIVESPEC_DATA_DIR: join(dir, "data"), ...env },
  });
  try {
    let out = "";
    proc.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => (out += chunk.toString()));
    const deadline = Date.now() + 15_000;
    while (!LISTENING.test(out)) {
      if (Date.now() > deadline || proc.exitCode !== null) throw new Error(`no server:\n${out}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    const [, base] = LISTENING.exec(out) ?? [];
    await body(base ?? "");
  } finally {
    proc.kill("SIGKILL");
    await rm(dir, { recursive: true, force: true });
  }
}

test("built binary has no fixture kind", async ({ page }) => {
  await withBinary({}, async (base) => {
    await page.goto(`${base}?d=fixture:a`);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Not found")).toBeVisible();
    await expect(dialog.locator("p.text-muted-foreground")).toHaveText("fixture: a");
  });
});

test("built binary serves no settings fixture and lists no fixture server", async ({ page }) => {
  await withBinary({}, async (base) => {
    const seeded = await page.request.post(
      new URL(`/_app/remote/${kitHash(FIXTURE_REMOTE)}/seedSettings`, base).href,
      { data: { payload: "" }, headers: { origin: new URL(base).origin } },
    );
    expect(seeded.status()).toBe(404);
    await page.goto(new URL("/settings?tab=mcp", base).href);
    await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
    await expect(page.getByText("No servers yet.")).toBeVisible();
    await expect(page.getByLabel("docs", { exact: true })).toHaveCount(0);
  });
});

test("a value set by the environment is read-only", async ({ page }) => {
  await withBinary({ LIVESPEC_LOG_LEVEL: "debug" }, async (base) => {
    await page.goto(new URL("/settings?tab=app", base).href);
    await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
    const level = page.getByLabel("Log level");
    await expect(level).toBeDisabled();
    await expect(level).toHaveValue("debug");
    await expect(page.getByText("Set by environment")).toBeVisible();
  });
});
