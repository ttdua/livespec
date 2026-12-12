import { domainError, err, isRecord, ok, type Async } from "@livespec/contracts";
import { GITEA_SCOPES, type GiteaScope } from "../domain/scopes.ts";
import type { ForgeErrorCode, GiteaProbe } from "../ports.ts";
import { statusError } from "./http.ts";

type Probe = { readonly scope: GiteaScope; readonly method: "GET" | "POST"; readonly path: string };

// The write probes send an invalid body, so Gitea's scope middleware answers before any handler can write.
const PROBES: readonly Probe[] = [
  { scope: "read:user", method: "GET", path: "/api/v1/user" },
  { scope: "read:organization", method: "GET", path: "/api/v1/user/orgs" },
  { scope: "write:repository", method: "POST", path: "/api/v1/user/repos" },
  {
    scope: "write:issue",
    method: "POST",
    path: "/api/v1/repos/livespec-scope-probe/livespec-scope-probe/issues",
  },
];

const MISSING_SCOPE_PREFIX = "token does not have at least one of required scope(s)";

type Outcome =
  | { readonly kind: "failure"; readonly code: ForgeErrorCode }
  | { readonly kind: "answer"; readonly scope: GiteaScope; readonly missing: boolean };

export type GiteaProbeOptions = { readonly fetch?: typeof fetch };

export function createGiteaProbe(opts: GiteaProbeOptions = {}): GiteaProbe {
  const doFetch = opts.fetch ?? fetch;

  async function probe(baseUrl: string, token: string, p: Probe): Promise<Outcome> {
    let res: Response;
    try {
      res = await doFetch(`${baseUrl.replace(/\/+$/, "")}${p.path}`, {
        method: p.method,
        headers: {
          Authorization: `token ${token}`,
          Accept: "application/json",
          ...(p.method === "POST" ? { "Content-Type": "application/json" } : {}),
        },
        ...(p.method === "POST" ? { body: "{}" } : {}),
        redirect: "error",
      });
    } catch {
      return { kind: "failure", code: "unavailable" };
    }
    const code = statusError(res.status, res.headers, "gitea");
    if (code !== undefined) return { kind: "failure", code };
    return {
      kind: "answer",
      scope: p.scope,
      missing: res.status === 403 && (await isScopeMessage(res)),
    };
  }

  return {
    async run(baseUrl, token): Async<readonly GiteaScope[], ForgeErrorCode> {
      const outcomes = await Promise.all(PROBES.map((p) => probe(baseUrl, token, p)));
      const codes = outcomes.flatMap((o) => (o.kind === "failure" ? [o.code] : []));
      const code = codes.includes("unauthorized") ? "unauthorized" : codes[0];
      if (code !== undefined) {
        return err(
          domainError(code, `Gitea at ${hostLabel(baseUrl)} could not be probed (${code})`),
        );
      }
      const missing = new Set(
        outcomes.flatMap((o) => (o.kind === "answer" && o.missing ? [o.scope] : [])),
      );
      return ok(GITEA_SCOPES.filter((s) => missing.has(s)));
    },
  };
}

function hostLabel(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return "the configured host";
  }
}

async function isScopeMessage(res: Response): Promise<boolean> {
  try {
    const body: unknown = await res.json();
    return (
      isRecord(body) &&
      typeof body["message"] === "string" &&
      body["message"].startsWith(MISSING_SCOPE_PREFIX)
    );
  } catch {
    return false;
  }
}
