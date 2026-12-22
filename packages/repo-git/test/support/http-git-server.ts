import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runHttpBackend } from "./cgi.ts";
import { gitSync, isolatedGitEnv, withoutGitEnv } from "./temp.ts";

export type GitServer = {
  url(repo: string): string;
  seed(repo: string, files: Record<string, string>): Promise<void>;
  branchHead(repo: string, branch: string): Promise<string | null>;
  addCommit(repo: string, branch: string, files: Record<string, string>): Promise<string>;
  stop(): Promise<void>;
};

export type GitServerOptions = { root: string; username: string; token: string };

function requireHttpBackend(): void {
  const proc = Bun.spawnSync(["git", "--exec-path"]);
  const execPath = proc.stdout.toString().trim();
  if (proc.exitCode !== 0 || !Bun.file(join(execPath, "git-http-backend")).size) {
    throw new Error("`git http-backend` is not available; install git with smart-HTTP support");
  }
}

/** Test-only smart-HTTP git server with Basic auth, backed by `git http-backend`. */
export async function startGitServer(opts: GitServerOptions): Promise<GitServer> {
  requireHttpBackend();
  const { root, username, token } = opts;
  mkdirSync(root, { recursive: true });
  const expected = `Basic ${Buffer.from(`${username}:${token}`).toString("base64")}`;
  const home = mkdtempSync(join(root, "server-home-"));
  const env = isolatedGitEnv(home);
  const bare = (repo: string) => join(root, `${repo}.git`);

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      if (req.headers.get("authorization") !== expected) {
        return new Response("unauthorized", {
          status: 401,
          headers: { "WWW-Authenticate": 'Basic realm="git"' },
        });
      }
      try {
        return await runHttpBackend(req, { projectRoot: root, user: username, gitEnv: env });
      } catch (cause) {
        return new Response(String(cause), { status: 500 });
      }
    },
  });

  function ensureBare(repo: string): string {
    const dir = bare(repo);
    mkdirSync(dirname(dir), { recursive: true });
    gitSync(root, env, "init", "--bare", "--initial-branch=main", dir);
    gitSync(dir, env, "config", "http.receivepack", "true");
    return dir;
  }

  function headOf(repo: string, branch: string): string | null {
    const proc = Bun.spawnSync(["git", "rev-parse", "--verify", "-q", `refs/heads/${branch}`], {
      cwd: bare(repo),
      env: { ...withoutGitEnv(process.env), ...env },
    });
    return proc.exitCode === 0 ? proc.stdout.toString().trim() : null;
  }

  function commitFiles(repo: string, branch: string, files: Record<string, string>): string {
    const scratch = mkdtempSync(join(root, "scratch-"));
    const remote = `file://${bare(repo)}`;
    gitSync(scratch, env, "init", "--initial-branch=main");
    if (headOf(repo, branch) !== null) {
      gitSync(scratch, env, "fetch", remote, `refs/heads/${branch}`);
      gitSync(scratch, env, "checkout", "-B", branch, "FETCH_HEAD");
    } else {
      gitSync(scratch, env, "checkout", "-B", branch);
    }
    for (const [path, content] of Object.entries(files)) {
      const file = join(scratch, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    gitSync(scratch, env, "add", "-A");
    gitSync(scratch, env, "commit", "--allow-empty", "-m", "test commit");
    gitSync(scratch, env, "push", remote, `${branch}:${branch}`);
    return gitSync(scratch, env, "rev-parse", "HEAD").trim();
  }

  return {
    url: (repo) => `http://127.0.0.1:${server.port}/${repo}.git`,
    async seed(repo, files) {
      ensureBare(repo);
      commitFiles(repo, "main", files);
    },
    async branchHead(repo, branch) {
      return headOf(repo, branch);
    },
    async addCommit(repo, branch, files) {
      return commitFiles(repo, branch, files);
    },
    async stop() {
      await server.stop(true);
    },
  };
}
