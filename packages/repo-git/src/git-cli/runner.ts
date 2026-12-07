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

/** Spawns the system `git`; `opts.env` is merged over the process environment. */
export const bunCommandRunner: CommandRunner = async (args, opts) => {
  const proc = Bun.spawn(["git", ...args], {
    cwd: opts.cwd,
    env: { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...opts.env },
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
