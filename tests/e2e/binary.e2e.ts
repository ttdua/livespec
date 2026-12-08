import { expect, test } from "@playwright/test";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SERVER = resolve(import.meta.dirname, "../../apps/web/build/server");
const TOKEN_URL = /(http:\/\/127\.0\.0\.1:\d+\/)\?t=([\w-]+)/;

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address ? done(address.port) : fail()));
    });
  });
}

test("built binary has no fixture kind", async ({ page }) => {
  if (!existsSync(SERVER)) throw new Error("run bun run build first");
  const dir = await mkdtemp(join(tmpdir(), "livespec-binary-e2e-"));
  const binary = join(dir, "server");
  await copyFile(SERVER, binary);
  const proc = spawn(binary, ["--no-open", "--port", String(await freePort())], {
    cwd: dir,
    env: { PATH: process.env.PATH ?? "", LIVESPEC_DATA_DIR: join(dir, "data") },
  });
  try {
    let out = "";
    proc.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => (out += chunk.toString()));
    const deadline = Date.now() + 15_000;
    while (!TOKEN_URL.test(out)) {
      if (Date.now() > deadline || proc.exitCode !== null) throw new Error(`no server:\n${out}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    const [, base, token] = TOKEN_URL.exec(out) ?? [];
    await page.goto(`${base}?t=${token}&d=fixture:a`);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Not found")).toBeVisible();
    await expect(dialog).toContainText("fixture");
    await expect(dialog).toContainText("a");
  } finally {
    proc.kill("SIGKILL");
    await rm(dir, { recursive: true, force: true });
  }
});
