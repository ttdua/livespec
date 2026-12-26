import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Logger, SessionConfinement } from "@livespec/contracts";
import { NO_SANDBOX_ACCESS, type SandboxAccess } from "../domain/sandbox-access.ts";
import { errorCode, errorName } from "../error-name.ts";
import { isInTemporaryFolder } from "./confinement.ts";
import { withoutNonoSettings } from "./environment.ts";

export type AgentCommand = { readonly command: string; readonly args: readonly string[] };

export type SandboxCheck = { ok: true } | { ok: false; reason: string };

/** Runs a command to its end. */
export type SandboxRunner = (
  a: AgentCommand & { cwd: string },
) => Promise<{ code: number | null; stdout: string; stderr: string }>;

type ProbeWrap = (
  a: AgentCommand & { path: string },
  c: SessionConfinement,
  access: SandboxAccess,
) => Promise<AgentCommand & { release(): Promise<void> }>;

export type CheckTarget = {
  /** The `nono` program to prove. */
  readonly nono: string;
  readonly platform: "darwin" | "linux";
  /** The `PATH` of the probe. */
  readonly path: string;
  /** Makes the folder for the probe inside the data directory and answers its real path. */
  folder(): Promise<string>;
  readonly wrap: ProbeWrap;
  readonly run: SandboxRunner;
  readonly logger: Logger;
};

/** The `nono` releases livespec is tested with. */
const SUPPORTED_VERSIONS = { label: "0.84.x", pattern: /^0\.84\.\d+$/ };
const VERSION_OUTPUT = /^nono (\d+\.\d+\.\d+\S*)/;
const PROBE_TIMEOUT_MS = 10_000;
const STDERR_LINE_LIMIT = 200;
const NOT_STARTED = "the sandbox did not start";
/** Writes into the locked folder (`$1`), then into the scratch folder (`$2`). */
const PROBE = 'echo x > "$1/probe"; echo x > "$2/probe"';

/** Runs a command with `env`, without the variables that configure `nono`, within 10 s. */
export const bunSandboxRunner =
  (env: Readonly<Record<string, string | undefined>>): SandboxRunner =>
  async ({ command, args, cwd }) => {
    const proc = Bun.spawn([command, ...args], {
      cwd,
      env: withoutNonoSettings(env),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: PROBE_TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { code, stdout, stderr };
  };

const failed = (reason: string): SandboxCheck => ({ ok: false, reason });

/** The verdict for an unexpected error, which is logged by name and code. */
export function failedUnexpectedly(logger: Logger, error: unknown): SandboxCheck {
  logger.warn("sandbox check failed", { error: errorName(error), code: errorCode(error) });
  return failed(NOT_STARTED);
}

/** Proves the version, then the lock by trying it in the data directory. Never rejects. */
export async function checkSandbox(target: CheckTarget): Promise<SandboxCheck> {
  try {
    const folder = await target.folder();
    const refused = await versionObjection(target, folder);
    if (refused !== undefined) return failed(refused);
    if (isInTemporaryFolder(folder, target.platform)) {
      return failed("the data directory lies in a temporary folder");
    }
    return await probe(target, folder);
  } catch (error) {
    return failedUnexpectedly(target.logger, error);
  }
}

async function versionObjection(t: CheckTarget, cwd: string): Promise<string | undefined> {
  const { stdout } = await t.run({ command: t.nono, args: ["--version"], cwd });
  const version = VERSION_OUTPUT.exec(stdout)?.[1];
  if (version === undefined) return "the version of nono is unknown";
  if (SUPPORTED_VERSIONS.pattern.test(version)) return undefined;
  return `nono ${version} is not supported, install ${SUPPORTED_VERSIONS.label}`;
}

async function runProbe(
  t: CheckTarget,
  wrapped: Awaited<ReturnType<ProbeWrap>>,
  cwd: string,
): Promise<string> {
  const { command, args } = wrapped;
  try {
    return (await t.run({ command, args, cwd })).stderr;
  } finally {
    await wrapped.release();
  }
}

async function probe(t: CheckTarget, folder: string): Promise<SandboxCheck> {
  const made = await mkdtemp(join(folder, "probe-"));
  try {
    const locked = join(made, "locked");
    const scratch = join(made, "scratch");
    await mkdir(locked);
    await mkdir(scratch);
    const shell = {
      command: "/bin/sh",
      args: ["-c", PROBE, "sh", locked, scratch],
      path: t.path,
    };
    const confinement = {
      lockedPaths: [locked],
      scratch,
      tmp: scratch,
      writablePaths: [],
      writableFiles: [],
    };
    const wrapped = await t.wrap(shell, confinement, NO_SANDBOX_ACCESS);
    const stderr = await runProbe(t, wrapped, made);
    if (!existsSync(join(scratch, "probe"))) return notStarted(stderr);
    if (existsSync(join(locked, "probe"))) return failed("the sandbox did not lock a folder");
    return { ok: true };
  } finally {
    await removeIfPossible(made, t.logger);
  }
}

/** Removes `folder`; a failure leaves it behind and is logged. */
async function removeIfPossible(folder: string, logger: Logger): Promise<void> {
  await rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
    logger.warn("sandbox probe folder not removed", { code: errorCode(error) });
  });
}

function notStarted(stderr: string): SandboxCheck {
  const line = stderr.split("\n", 1)[0]?.slice(0, STDERR_LINE_LIMIT) ?? "";
  return failed(line === "" ? NOT_STARTED : `${NOT_STARTED}: ${line}`);
}
