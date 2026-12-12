export const FORGE_KINDS = ["github", "gitea"] as const;
export type ForgeKind = (typeof FORGE_KINDS)[number];

/** Opaque key: `github:<host>:<user>` or `gitea:<host>:<login>`. */
export type AccountRef = string;

export type ForgeAccount = {
  readonly ref: AccountRef;
  readonly forge: ForgeKind;
  readonly host: string;
  readonly user: string;
  readonly teaLogin?: string;
  readonly baseUrl?: string;
};

export type Connection = ForgeAccount & { readonly connectedAt: Date };

export type GhAccount = { readonly host: string; readonly user: string };

/** A tea login; `user` and `token` are `""` when absent. */
export type TeaLogin = {
  readonly name: string;
  readonly url: string;
  readonly user: string;
  readonly token: string;
};

/** URL authority (host plus port), or `undefined` when the URL is invalid. */
export function hostOf(url: string): string | undefined {
  try {
    const host = new URL(url).host;
    return host === "" ? undefined : host;
  } catch {
    return undefined;
  }
}

function parseHttpUrl(url: string): URL | undefined {
  try {
    const u = new URL(url);
    return (u.protocol === "http:" || u.protocol === "https:") && u.host !== "" ? u : undefined;
  } catch {
    return undefined;
  }
}

export function githubAccount(a: GhAccount): ForgeAccount {
  return { ref: `github:${a.host}:${a.user}`, forge: "github", host: a.host, user: a.user };
}

/** Never carries the login token. `undefined` when the URL is invalid. */
export function giteaAccount(l: TeaLogin): ForgeAccount | undefined {
  const u = parseHttpUrl(l.url);
  if (u === undefined) return undefined;
  const host = u.host;
  return {
    ref: `gitea:${host}:${l.name}`,
    forge: "gitea",
    host,
    user: l.user,
    teaLogin: l.name,
    baseUrl: `${u.origin}${u.pathname}`.replace(/\/+$/, ""),
  };
}
