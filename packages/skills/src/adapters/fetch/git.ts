import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainError, err, hasAsciiControl, ok, type Async } from "@livespec/contracts";
import { bunCommandRunner, type CommandResult, type CommandRunner } from "@livespec/repo-git";
import type { SourceFetcher } from "../../ports.ts";
import type { FetchErrorCode, Snapshot } from "../../domain/values.ts";
import { readFolderFiles } from "./folder.ts";

export type GitFetcherOpts = {
  allowedSchemes?: readonly string[];
  runner?: CommandRunner;
  tempDir?: string;
};

const TIMEOUT_MS = 120_000;
const DEFAULT_SCHEMES = ["https:"] as const;
/** Punctuation git refuses in a ref; control characters are checked by `hasAsciiControl`. */
const FORBIDDEN_REF_CHARS = /[ ~^:?*[\\]/;

function validRef(ref: string): boolean {
  return (
    ref !== "" &&
    !ref.startsWith("-") &&
    !ref.startsWith("/") &&
    !ref.endsWith("/") &&
    !ref.endsWith(".lock") &&
    !ref.endsWith(".") &&
    !ref.includes("..") &&
    !ref.includes("@{") &&
    !ref.includes("//") &&
    ref !== "@" &&
    !hasAsciiControl(ref) &&
    !FORBIDDEN_REF_CHARS.test(ref)
  );
}

function validUrl(raw: string, schemes: readonly string[]): boolean {
  try {
    const url = new URL(raw);
    return url.username === "" && url.password === "" && schemes.includes(url.protocol);
  } catch {
    return false;
  }
}

/** Lets git use only the allowed transports, so `insteadOf` rewrites cannot reach others. */
function protocolEnv(schemes: readonly string[]): Record<string, string> {
  return { GIT_ALLOW_PROTOCOL: schemes.map((s) => s.replace(/:$/, "")).join(":") };
}

function failure(r: CommandResult) {
  const missingRef = r.stderr.includes("couldn't find remote ref");
  return err(
    domainError<FetchErrorCode>(
      missingRef ? "not-found" : "unreachable",
      missingRef ? "ref not found" : "git failed",
    ),
  );
}

export function gitFetcher(opts: GitFetcherOpts = {}): SourceFetcher {
  const schemes = opts.allowedSchemes ?? DEFAULT_SCHEMES;
  const runner = opts.runner ?? bunCommandRunner;
  const env = protocolEnv(schemes);
  return {
    async fetch(spec): Async<Snapshot, FetchErrorCode> {
      if (spec.kind !== "git" || !validUrl(spec.url, schemes) || !validRef(spec.ref)) {
        return err(domainError("invalid-source", "invalid git url or ref"));
      }
      const dir = await mkdtemp(join(opts.tempDir ?? tmpdir(), "skills-git-"));
      try {
        const steps = [
          ["init"],
          ["remote", "add", "origin", spec.url],
          ["fetch", "--depth", "1", "--no-tags", "origin", spec.ref],
          ["checkout", "--detach", "FETCH_HEAD"],
        ];
        for (const args of steps) {
          const r = await runner(args, { cwd: dir, env, timeoutMs: TIMEOUT_MS });
          if (r.code !== 0 || r.timedOut) return failure(r);
        }
        const head = await runner(["rev-parse", "HEAD"], {
          cwd: dir,
          env,
          timeoutMs: TIMEOUT_MS,
        });
        if (head.code !== 0 || head.timedOut) return failure(head);
        const files = await readFolderFiles(dir);
        if (!files.ok) return files;
        return ok({ revision: head.stdout.trim(), files: files.value });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
