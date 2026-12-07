import { domainError, err, ok, type Async } from "@livespec/contracts";
import type { GhAccount } from "../domain/account.ts";
import type { KnownTokens } from "../domain/known-tokens.ts";
import { redactTokens } from "../domain/redact.ts";
import type { ForgeErrorCode, GhCli } from "../ports.ts";

export type GhCliOptions = {
  readonly command?: string;
  /** Passed to the child as is; omitted in production so the child inherits the parent environment. */
  readonly env?: Record<string, string>;
  readonly knownTokens: KnownTokens;
};

type Run = { readonly exitCode: number; readonly stdout: string; readonly stderrLine: string };

/** `gh` runner: the message carries fixed text plus the first stderr line, redacted. */
export function createGhCli(opts: GhCliOptions): GhCli {
  const command = opts.command ?? "gh";
  const redact = (text: string) => redactTokens(text, opts.knownTokens.list());

  async function run(args: readonly string[]): Promise<Run | undefined> {
    try {
      const proc = Bun.spawn([command, ...args], {
        stdout: "pipe",
        stderr: "pipe",
        ...(opts.env === undefined ? {} : { env: opts.env }),
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      const stderrLine = stderr.split("\n").find((l) => l.trim() !== "") ?? "";
      return { exitCode, stdout, stderrLine: redact(stderrLine.trim()) };
    } catch {
      return undefined;
    }
  }

  const fail = (code: ForgeErrorCode, text: string, r?: Run) =>
    err(domainError(code, r?.stderrLine ? `${text}: ${r.stderrLine}` : text));

  return {
    async listAccounts(): Async<readonly GhAccount[], ForgeErrorCode> {
      const r = await run(["auth", "status", "--json", "hosts"]);
      if (r === undefined) return fail("unavailable", "gh is not installed or could not start");
      if (r.exitCode !== 0) return fail("unavailable", "gh auth status failed", r);
      const accounts = parseAccounts(r.stdout);
      return accounts === undefined
        ? fail("invalid", "Unexpected output from gh auth status --json hosts")
        : ok(accounts);
    },

    async readToken(host, user): Async<string, ForgeErrorCode> {
      const r = await run(["auth", "token", "-h", host, "-u", user]);
      if (r === undefined) return fail("unavailable", "gh is not installed or could not start");
      const token = r.stdout.trim();
      if (r.exitCode !== 0 || token === "") return fail("unauthorized", "gh holds no token", r);
      opts.knownTokens.add(token);
      return ok(token);
    },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseAccounts(text: string): GhAccount[] | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(json) || !isRecord(json["hosts"])) return undefined;
  const accounts: GhAccount[] = [];
  for (const [host, entries] of Object.entries(json["hosts"])) {
    if (!Array.isArray(entries)) return undefined;
    const seen = new Set<string>();
    for (const entry of entries) {
      if (!isRecord(entry) || typeof entry["login"] !== "string") return undefined;
      const user = entry["login"];
      if (user === "" || seen.has(user)) continue;
      seen.add(user);
      accounts.push({ host, user });
    }
  }
  return accounts;
}
