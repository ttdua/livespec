export type CommandResult = {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  /** The caller's signal aborted and the process was killed. */
  readonly aborted?: boolean;
};

export type RunOptions = {
  readonly cwd?: string;
  readonly env: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  /** Receives stderr text as it arrives; the full stderr is still returned. */
  readonly onStderr?: (chunk: string) => void;
  /** Called right after the process was spawned. */
  readonly onSpawn?: () => void;
  /** Absolute folder whose hooks a git command runs; without it the command runs no hooks. */
  readonly hooksPath?: string;
};

/** Runs `git <args>`; `args` excludes the leading `git`. */
export type CommandRunner = (args: readonly string[], opts: RunOptions) => Promise<CommandResult>;

/** A `hooksPath` that holds no hooks. */
export const NO_HOOKS = "/dev/null";
const KILL_GRACE_MS = 500;
const INHERITED_ENV = ["PATH", "HOME", "TMPDIR", "LANG"] as const;
const OWN_PROCESS_GROUP = true;
/** Every hook event git knows. */
const HOOK_EVENTS = [
  "applypatch-msg",
  "pre-applypatch",
  "post-applypatch",
  "pre-commit",
  "pre-merge-commit",
  "prepare-commit-msg",
  "commit-msg",
  "post-commit",
  "pre-rebase",
  "post-checkout",
  "post-merge",
  "pre-push",
  "pre-receive",
  "update",
  "proc-receive",
  "post-receive",
  "post-update",
  "reference-transaction",
  "push-to-checkout",
  "pre-auto-gc",
  "post-rewrite",
  "sendemail-validate",
  "fsmonitor-watchman",
  "p4-changelist",
  "p4-prepare-changelist",
  "p4-post-changelist",
  "p4-pre-submit",
  "post-index-change",
] as const;
/** Switches off, for every event, the hooks that git config files define. */
const NO_CONFIGURED_HOOKS = Object.fromEntries(
  HOOK_EVENTS.map((event) => [`hook.${event}.enabled`, "false"]),
);

/** Only the variables a child process needs; everything else in the parent stays out. */
export function inheritedEnv(): Record<string, string> {
  const base: Record<string, string> = {};
  for (const name of INHERITED_ENV) {
    const value = process.env[name];
    if (value !== undefined) base[name] = value;
  }
  return base;
}

/** `env` with `config` added after the git config that `env` already passes, so `config` wins. */
function withGitConfig(
  env: Readonly<Record<string, string>>,
  config: Readonly<Record<string, string>>,
): Record<string, string> {
  const first = Number(env["GIT_CONFIG_COUNT"] ?? 0);
  const merged: Record<string, string> = { ...env };
  const entries = Object.entries(config);
  for (const [offset, [key, value]] of entries.entries()) {
    merged[`GIT_CONFIG_KEY_${first + offset}`] = key;
    merged[`GIT_CONFIG_VALUE_${first + offset}`] = value;
  }
  merged["GIT_CONFIG_COUNT"] = String(first + entries.length);
  return merged;
}

function childEnv(opts: RunOptions): Record<string, string> {
  const env = { ...inheritedEnv(), LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...opts.env };
  return withGitConfig(env, {
    "core.fsmonitor": "",
    "core.useReplaceRefs": "false",
    "core.commitGraph": "false",
    "init.templateDir": "",
    "core.hooksPath": opts.hooksPath ?? NO_HOOKS,
    ...NO_CONFIGURED_HOOKS,
  });
}

async function readStream(
  stream: ReadableStream<Uint8Array>,
  onChunk?: (chunk: string) => void,
): Promise<string> {
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  let text = "";
  for await (const bytes of stream) {
    const chunk = decoder.decode(bytes, { stream: true });
    text += chunk;
    if (chunk !== "") onChunk?.(chunk);
  }
  const rest = decoder.decode();
  if (rest !== "") {
    text += rest;
    onChunk?.(rest);
  }
  return text;
}

/** Signals the whole process group of a detached child; an already gone group is fine. */
function killGroup(pid: number, signal: "SIGTERM" | "SIGKILL"): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // ESRCH: nothing left to signal.
  }
}

/**
 * Spawns the system `git` with an allow-listed environment plus `opts.env`. The command runs the
 * hooks in `opts.hooksPath`. Git config files and the `GIT_CONFIG_*` entries of `opts.env` cannot
 * name another hooks folder, a `core.fsmonitor` program or a template folder. Hooks defined in
 * config files (git 2.54 and later) are off on git 2.56.1; git 2.54.0 does not honour the switch
 * and runs them; other versions from 2.54 on were not tested. Replacement refs and the commit-graph
 * file are off too, so parents are read from the commit objects.
 */
export const bunCommandRunner: CommandRunner = (args, opts) =>
  runProcess(["git", ...args], { ...opts, env: childEnv(opts) });

/** Runs `command` in its own process group with exactly `opts.env`; kills the group on timeout or abort. */
export async function runProcess(
  command: readonly string[],
  opts: RunOptions,
): Promise<CommandResult> {
  if (opts.signal?.aborted === true) {
    return { code: null, stdout: "", stderr: "", timedOut: false, aborted: true };
  }
  const proc = Bun.spawn([...command], {
    ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
    env: opts.env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    detached: OWN_PROCESS_GROUP,
  });
  opts.onSpawn?.();
  // Mutated from timer and abort callbacks; a plain `let` would be narrowed to `false` after the awaits.
  const state = { timedOut: false, aborted: false };
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const { promise: abandoned, resolve: abandon } = Promise.withResolvers<void>();
  // SIGTERM, then SIGKILL after the grace period, then stop waiting for pipes.
  const stop = () => {
    if (killTimer !== undefined) return;
    killGroup(proc.pid, "SIGTERM");
    killTimer = setTimeout(() => {
      killGroup(proc.pid, "SIGKILL");
      // A grandchild may still hold the pipes; stop waiting for them.
      killTimer = setTimeout(abandon, KILL_GRACE_MS);
    }, KILL_GRACE_MS);
  };
  const timer = setTimeout(() => {
    state.timedOut = true;
    stop();
  }, opts.timeoutMs);
  const onAbort = () => {
    if (state.timedOut) return; // the timeout already owns the kill
    state.aborted = true;
    stop();
  };
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const finished = Promise.all([
      readStream(proc.stdout),
      readStream(proc.stderr, opts.onStderr),
      proc.exited,
    ]);
    const outcome = await Promise.race([finished, abandoned.then(() => null)]);
    if (outcome === null) return { code: null, stdout: "", stderr: "", ...state };
    const [stdout, stderr, code] = outcome;
    return {
      code: state.timedOut || state.aborted ? null : code,
      stdout,
      stderr,
      ...state,
    };
  } finally {
    clearTimeout(timer);
    clearTimeout(killTimer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
