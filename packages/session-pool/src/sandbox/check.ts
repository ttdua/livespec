import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";
import type { AgentCommand } from "./command.ts";

export type SandboxCheck = { ok: true } | { ok: false; reason: string };

/** Runs a command to its end. */
export type SandboxRunner = (
  a: AgentCommand & { cwd: string },
) => Promise<{ code: number | null; stderr: string }>;

type Wrap = (a: AgentCommand, c: SessionConfinement) => AgentCommand;

const PROBE_TIMEOUT_MS = 10_000;
const STDERR_LINE_LIMIT = 200;
export const NOT_STARTED = "the sandbox did not start";
/** Writes into the locked folder (`$1`), then into the scratch folder (`$2`). */
const PROBE = 'echo x > "$1/probe"; echo x > "$2/probe"';

export const bunSandboxRunner: SandboxRunner = async ({ command, args, cwd }) => {
  const proc = Bun.spawn([command, ...args], {
    cwd,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "pipe",
    timeout: PROBE_TIMEOUT_MS,
    killSignal: "SIGKILL",
  });
  const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  return { code, stderr };
};

/** Proves the lock by trying it in a temporary folder. Never rejects. */
export async function checkSandbox(wrap: Wrap, run: SandboxRunner): Promise<SandboxCheck> {
  try {
    return await probe(wrap, run);
  } catch {
    // The reason stays fixed: an error's message may carry host details.
    return { ok: false, reason: NOT_STARTED };
  }
}

async function probe(wrap: Wrap, run: SandboxRunner): Promise<SandboxCheck> {
  const made = await mkdtemp(join(tmpdir(), "livespec-sandbox-"));
  try {
    // The sandbox matches real paths; the macOS temporary folder is behind a link.
    const dir = await realpath(made);
    const locked = join(dir, "locked");
    const scratch = join(dir, "scratch");
    await mkdir(locked);
    await mkdir(scratch);
    const shell = { command: "/bin/sh", args: ["-c", PROBE, "sh", locked, scratch] };
    const confinement = { lockedPaths: [locked], scratch, tmp: scratch };
    const { stderr } = await run({ ...wrap(shell, confinement), cwd: dir });
    // The files are the evidence; the exit code is the locked write's failure either way.
    if (!existsSync(join(scratch, "probe"))) return notStarted(stderr);
    if (existsSync(join(locked, "probe"))) {
      return { ok: false, reason: "the sandbox did not lock a folder" };
    }
    return { ok: true };
  } finally {
    // A leftover in the temporary folder must not change the verdict.
    await rm(made, { recursive: true, force: true }).catch(() => undefined);
  }
}

function notStarted(stderr: string): SandboxCheck {
  const line = stderr.split("\n", 1)[0]?.slice(0, STDERR_LINE_LIMIT) ?? "";
  return { ok: false, reason: line === "" ? NOT_STARTED : `${NOT_STARTED}: ${line}` };
}
