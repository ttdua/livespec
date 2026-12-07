export type ForgeKind = "github" | "gitea";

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

export function githubAccount(a: GhAccount): ForgeAccount {
  return { ref: `github:${a.host}:${a.user}`, forge: "github", host: a.host, user: a.user };
}

/** Never carries the login token. `undefined` when the URL is invalid. */
export function giteaAccount(l: TeaLogin): ForgeAccount | undefined {
  const host = hostOf(l.url);
  if (host === undefined) return undefined;
  return {
    ref: `gitea:${host}:${l.name}`,
    forge: "gitea",
    host,
    user: l.user,
    teaLogin: l.name,
    baseUrl: l.url.replace(/\/+$/, ""),
  };
}
