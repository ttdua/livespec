import * as v from "valibot";
import type { GiteaHttp } from "../../src/gitea/http.ts";
import { isRecord } from "@livespec/contracts";
import { scrubEmails, type Exchange } from "../support/cassette.ts";

const VARIABLES = [
  "LIVESPEC_GITEA_BASE_URL",
  "LIVESPEC_GITEA_USER",
  "LIVESPEC_GITEA_REPO",
  "LIVESPEC_GITEA_TOKEN",
] as const;

export type GiteaFixtureMode =
  | { readonly kind: "replay" }
  | {
      readonly kind: "record";
      readonly baseUrl: string;
      readonly host: string;
      readonly owner: string;
      readonly name: string;
      readonly user: string;
      readonly token: string;
    };

/** Replay by default; record needs `LIVESPEC_GITEA_RECORD=1` and the four other variables. */
export function giteaFixtureMode(
  env: Readonly<Record<string, string | undefined>>,
): GiteaFixtureMode {
  if (env.LIVESPEC_GITEA_RECORD !== "1") return { kind: "replay" };
  const [baseUrl, user, repo, token] = VARIABLES.map((name) => env[name]);
  const [owner, name, ...rest] = (repo ?? "").split("/");
  const filled = (s: string | undefined): s is string => s !== undefined && s !== "";
  if (
    !filled(baseUrl) ||
    !filled(user) ||
    !filled(token) ||
    !filled(owner) ||
    !filled(name) ||
    rest.length > 0 ||
    !URL.canParse(baseUrl)
  ) {
    throw new Error(
      `LIVESPEC_GITEA_RECORD=1 needs ${VARIABLES.join(", ")} (LIVESPEC_GITEA_REPO=<owner>/<repo>, LIVESPEC_GITEA_BASE_URL a URL)`,
    );
  }
  return { kind: "record", baseUrl, host: new URL(baseUrl).host, owner, name, user, token };
}

type SandboxOptions = {
  readonly http: GiteaHttp;
  readonly repo: { readonly owner: string; readonly name: string };
  readonly baseBranch: string;
  readonly runId: string;
};

/** Creates a fresh head branch with one commit per call, through the authenticated `http`. */
export function createGiteaSandbox(o: SandboxOptions): { nextHeadBranch(): Promise<string> } {
  let n = 0;
  return {
    async nextHeadBranch() {
      n += 1;
      const branch = `livespec-fixture/${o.runId}-${n}`;
      const result = await o.http.request(
        {
          op: "sandbox.commit",
          method: "POST",
          path: `/repos/${o.repo.owner}/${o.repo.name}/contents/fixtures/${o.runId}-${n}.txt`,
          body: {
            branch: o.baseBranch,
            new_branch: branch,
            message: `fixture ${o.runId}-${n}`,
            content: Buffer.from(String(n)).toString("base64"),
          },
        },
        v.unknown(),
      );
      if (!result.ok) throw new Error(`sandbox setup failed: ${result.error.message}`);
      return branch;
    },
  };
}

/** Keeps only the sandbox repo in `/user/repos` answers and redacts e-mail addresses. */
export function giteaHygiene(repo: string): (ex: Exchange) => Exchange {
  return (ex) => {
    const path = ex.request.path.split("?")[0];
    const body =
      path === "/api/v1/user/repos" && Array.isArray(ex.response.body)
        ? ex.response.body.filter((r: unknown) => isRecord(r) && r["full_name"] === repo)
        : ex.response.body;
    const response = { ...ex.response, ...(body === undefined ? {} : { body: scrubEmails(body) }) };
    return { request: ex.request, response };
  };
}
