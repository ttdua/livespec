import {
  domainError,
  err,
  ok,
  type GitAuth,
  type GitErrorCode,
  type Result,
} from "@livespec/contracts";
import type { DomainError } from "@livespec/contracts";
import { credentialEnv, redact } from "./credentials.ts";
import { mapGitError } from "./errors.ts";
import { bunCommandRunner, type CommandResult, type CommandRunner } from "./runner.ts";

export type GitFailure = DomainError<GitErrorCode>;
export type GitResult<T> = Result<T, GitFailure>;

/** `failure` with the code `failed`, whatever git said. */
export const asFailed = ({ message, details }: GitFailure): GitResult<never> =>
  err(domainError("failed", message, details));

export type ExecOptions = {
  readonly cwd?: string;
  readonly auth?: GitAuth;
  readonly network?: boolean;
  /** Code for a non-zero exit that matches no known stderr pattern. */
  readonly fallback?: GitErrorCode;
  /** Kills the process when aborted; the result is `failed` with `details.cancelled`. */
  readonly signal?: AbortSignal;
  /** Receives stderr text as it arrives. */
  readonly onStderr?: (chunk: string) => void;
  /** Called when the process was actually spawned (not for the version probe). */
  readonly onSpawn?: () => void;
  /** Absolute folder whose hooks the command runs; none run without it or together with `auth`. */
  readonly hooksPath?: string;
};

export type ExecConfig = {
  readonly runner?: CommandRunner;
  readonly env?: Readonly<Record<string, string>>;
  readonly localTimeoutMs?: number;
  readonly networkTimeoutMs?: number;
};

const MIN_VERSION = [2, 38] as const;
const TOO_OLD: GitFailure = domainError("failed", "git 2.38 or later is required");
const cancelled = (): GitFailure =>
  domainError("failed", "git command cancelled", { cancelled: true });
const BASE_ENV = { GIT_ASKPASS: "", SSH_ASKPASS: "", GIT_TERMINAL_PROMPT: "0" };
/** Switches off replacement refs and grafts; the graft file is a path that cannot exist. */
const STORED_HISTORY_ENV = { GIT_NO_REPLACE_OBJECTS: "1", GIT_GRAFT_FILE: "/dev/null/grafts" };

function versionTooOld(output: string): boolean {
  const match = /(\d+)\.(\d+)/.exec(output);
  if (match === null) return true;
  const [major, minor] = [Number(match[1]), Number(match[2])];
  return major < MIN_VERSION[0] || (major === MIN_VERSION[0] && minor < MIN_VERSION[1]);
}

/**
 * Runs git commands with a stable environment, timeouts, redaction and a one-time version check.
 * Commands read the stored history: replacement refs and grafts do not apply, whatever `env` says.
 */
export class GitExec {
  readonly #runner: CommandRunner;
  readonly #env: Readonly<Record<string, string>>;
  readonly #localTimeoutMs: number;
  readonly #networkTimeoutMs: number;
  #version: Promise<GitFailure | null> | undefined;

  constructor(config: ExecConfig = {}) {
    this.#runner = config.runner ?? bunCommandRunner;
    this.#env = { ...BASE_ENV, ...config.env, ...STORED_HISTORY_ENV };
    this.#localTimeoutMs = config.localTimeoutMs ?? 60_000;
    this.#networkTimeoutMs = config.networkTimeoutMs ?? 600_000;
  }

  /** Run a command; only spawn problems, timeouts and an old git are errors. */
  async raw(args: readonly string[], opts: ExecOptions = {}): Promise<GitResult<CommandResult>> {
    this.#version ??= this.#checkVersion();
    const tooOld = await this.#version;
    if (tooOld !== null) return err(tooOld);
    if (opts.signal?.aborted === true) return err(cancelled());
    const env = opts.auth === undefined ? this.#env : { ...this.#env, ...credentialEnv(opts.auth) };
    const hooksPath = opts.auth === undefined ? opts.hooksPath : undefined;
    const timeoutMs = opts.network === true ? this.#networkTimeoutMs : this.#localTimeoutMs;
    try {
      const result = await this.#runner(args, {
        ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
        env,
        timeoutMs,
        ...(opts.signal === undefined ? {} : { signal: opts.signal }),
        ...(opts.onStderr === undefined ? {} : { onStderr: opts.onStderr }),
        ...(opts.onSpawn === undefined ? {} : { onSpawn: opts.onSpawn }),
        ...(hooksPath === undefined ? {} : { hooksPath }),
      });
      if (result.aborted === true) return err(cancelled());
      if (result.timedOut) {
        return err(domainError("failed", `git ${args[0]} timed out`, { timedOut: true }));
      }
      return ok(result);
    } catch (error) {
      const message = redact(error instanceof Error ? error.message : String(error), opts.auth);
      return err(domainError("failed", message));
    }
  }

  /** Run a command; a non-zero exit becomes a mapped, redacted error. */
  async run(args: readonly string[], opts: ExecOptions = {}): Promise<GitResult<CommandResult>> {
    const result = await this.raw(args, opts);
    if (!result.ok || result.value.code === 0) return result;
    return err(this.failure(args, result.value, opts));
  }

  failure(args: readonly string[], result: CommandResult, opts: ExecOptions = {}): GitFailure {
    const stderr = result.stderr.trim();
    const text = stderr === "" ? `git ${args[0]} exited with ${result.code}` : stderr;
    return domainError(mapGitError(stderr, opts.fallback), redact(text, opts.auth));
  }

  async #checkVersion(): Promise<GitFailure | null> {
    const version = await this.#probeVersion();
    // Only a definite answer is cached; transient failures are retried.
    if (version !== null && version !== TOO_OLD) this.#version = undefined;
    return version;
  }

  async #probeVersion(): Promise<GitFailure | null> {
    try {
      const result = await this.#runner(["--version"], {
        env: this.#env,
        timeoutMs: this.#localTimeoutMs,
      });
      if (result.timedOut) return domainError("failed", "git --version timed out");
      if (result.code !== 0) {
        const detail = result.stderr.trim() || `exit code ${result.code}`;
        return domainError("failed", `git --version failed: ${detail}`);
      }
      if (versionTooOld(result.stdout)) return TOO_OLD;
      return null;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return domainError("failed", `git is not available: ${reason}`);
    }
  }
}
