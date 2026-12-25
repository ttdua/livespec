import * as v from "valibot";
import type { GithubHttp } from "../../src/github/http.ts";

export type FixtureMode =
  | { readonly kind: "replay" }
  | {
      readonly kind: "record";
      readonly host: string;
      readonly owner: string;
      readonly name: string;
      readonly user: string;
    };

/** Replay by default; record needs all three `LIVESPEC_GITHUB_*` variables. */
export function fixtureMode(env: Readonly<Record<string, string | undefined>>): FixtureMode {
  if (env.LIVESPEC_GITHUB_RECORD !== "1") return { kind: "replay" };
  const sandbox = env.LIVESPEC_GITHUB_SANDBOX;
  const user = env.LIVESPEC_GITHUB_USER;
  const [owner, name, ...rest] = (sandbox ?? "").split("/");
  if (
    owner === undefined ||
    owner === "" ||
    name === undefined ||
    name === "" ||
    rest.length > 0 ||
    user === undefined ||
    user === ""
  ) {
    throw new Error(
      "LIVESPEC_GITHUB_RECORD=1 needs LIVESPEC_GITHUB_SANDBOX=<owner>/<repo> and LIVESPEC_GITHUB_USER=<user>",
    );
  }
  return { kind: "record", host: "github.com", owner, name, user };
}

type SandboxOptions = {
  readonly http: GithubHttp;
  readonly repo: { readonly owner: string; readonly name: string };
  readonly baseBranch: string;
  readonly runId: string;
};

type GithubSandbox = {
  /** Creates a fresh head branch with one commit. */
  nextHeadBranch(): Promise<string>;
  /** Puts one more commit on `branch`; returns its sha. */
  pushTo(branch: string): Promise<string>;
};

const CommitAnswerSchema = v.object({ commit: v.object({ sha: v.string() }) });

/** Writes one new file per commit, through the authenticated `http`. */
export function createSandbox(o: SandboxOptions): GithubSandbox {
  const base = `/repos/${o.repo.owner}/${o.repo.name}`;
  let n = 0;
  const must = <T>(r: { ok: true; value: T } | { ok: false; error: { message: string } }): T => {
    if (!r.ok) throw new Error(`sandbox setup failed: ${r.error.message}`);
    return r.value;
  };
  async function commit(branch: string): Promise<string> {
    const result = await o.http.request(
      {
        op: "sandbox.commit",
        method: "PUT",
        path: `${base}/contents/fixtures/${o.runId}-${n}.txt`,
        body: {
          message: `fixture ${o.runId}-${n}`,
          content: Buffer.from(String(n)).toString("base64"),
          branch,
        },
      },
      CommitAnswerSchema,
    );
    return must(result).body.commit.sha;
  }
  return {
    async nextHeadBranch() {
      n += 1;
      const branch = `livespec-fixture/${o.runId}-${n}`;
      const ref = must(
        await o.http.request(
          {
            op: "sandbox.baseRef",
            method: "GET",
            path: `${base}/git/ref/heads/${o.baseBranch}`,
          },
          v.object({ object: v.object({ sha: v.string() }) }),
        ),
      );
      must(
        await o.http.request(
          {
            op: "sandbox.createRef",
            method: "POST",
            path: `${base}/git/refs`,
            body: { ref: `refs/heads/${branch}`, sha: ref.body.object.sha },
          },
          v.unknown(),
        ),
      );
      await commit(branch);
      return branch;
    },
    pushTo(branch) {
      n += 1;
      return commit(branch);
    },
  };
}
