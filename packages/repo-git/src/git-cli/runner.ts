export type CommandResult = {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
};

/** Runs `git <args>`; `args` excludes the leading `git`. */
export type CommandRunner = (
  args: readonly string[],
  opts: {
    readonly cwd?: string;
    readonly env: Readonly<Record<string, string>>;
    readonly timeoutMs: number;
  },
) => Promise<CommandResult>;

const KILL_GRACE_MS = 500;
const INHERITED_ENV = ["PATH", "HOME", "TMPDIR", "LANG"] as const;

/** Only the variables a child process needs; everything else in the parent stays out. */
export function inheritedEnv(): Record<string, string> {
  const base: Record<string, string> = {};
  for (const name of INHERITED_ENV) {
    const value = process.env[name];
    if (value !== undefined) base[name] = value;
  }
  return base;
}

function childEnv(extra: Readonly<Record<string, string>>): Record<string, string> {
  return { ...inheritedEnv(), LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...extra };
}

/** Spawns the system `git` with an allow-listed environment plus `opts.env`. */
export const bunCommandRunner: CommandRunner = async (args, opts) => {
  const proc = Bun.spawn(["git", ...args], {
    cwd: opts.cwd,
    env: childEnv(opts.env),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  let abandon: () => void = () => {};
  const abandoned = new Promise<void>((resolve) => (abandon = resolve));
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill("SIGTERM");
    killTimer = setTimeout(() => {
      proc.kill("SIGKILL");
      // A grandchild may still hold the pipes; stop waiting for them.
      killTimer = setTimeout(abandon, KILL_GRACE_MS);
    }, KILL_GRACE_MS);
  }, opts.timeoutMs);
  try {
    const finished = Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    const outcome = await Promise.race([finished, abandoned.then(() => null)]);
    if (outcome === null) return { code: null, stdout: "", stderr: "", timedOut };
    const [stdout, stderr, code] = outcome;
    return { code: timedOut ? null : code, stdout, stderr, timedOut };
  } finally {
    clearTimeout(timer);
    clearTimeout(killTimer);
  }
};
