import type { ForgeAccount } from "./account.ts";
import { GITEA_SCOPES, type GiteaScope, type GithubScope } from "./scopes.ts";

export type ScopeFix =
  | { readonly kind: "command"; readonly command: string }
  | {
      readonly kind: "new-token";
      readonly settingsUrl: string;
      readonly scopes: readonly GiteaScope[];
      readonly commands: readonly string[];
    };

export function githubFix(c: ForgeAccount, missing: readonly GithubScope[]): ScopeFix {
  return {
    kind: "command",
    command: `gh auth refresh -h ${c.host} -u ${c.user} -s ${missing.join(",")}`,
  };
}

export function giteaFix(c: ForgeAccount): ScopeFix {
  const baseUrl = c.baseUrl ?? `https://${c.host}`;
  const name = c.teaLogin ?? c.user;
  return {
    kind: "new-token",
    settingsUrl: `${baseUrl}/user/settings/applications`,
    scopes: [...GITEA_SCOPES],
    commands: [
      `tea login delete ${name}`,
      `tea login add --name ${name} --url ${baseUrl} --token <new token>`,
    ],
  };
}
