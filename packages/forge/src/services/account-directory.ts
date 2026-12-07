import type { ForgeAccount } from "../domain/account.ts";
import { githubAccount, giteaAccount } from "../domain/account.ts";
import type { AccountFailure, GhCli, TeaLogins } from "../ports.ts";

export type AccountList = {
  readonly accounts: readonly ForgeAccount[];
  readonly failures: readonly AccountFailure[];
};

export interface AccountDirectory {
  list(): Promise<AccountList>;
}

/** GitHub accounts from `gh`, then Gitea logins from tea that have a user and a token. */
export function createAccountDirectory(d: { gh: GhCli; tea: TeaLogins }): AccountDirectory {
  return {
    async list() {
      const [gh, logins] = await Promise.all([d.gh.listAccounts(), d.tea.list()]);
      const github = gh.ok ? gh.value.map(githubAccount) : [];
      const gitea = logins
        .filter((l) => l.user !== "" && l.token !== "")
        .map(giteaAccount)
        .filter((a): a is ForgeAccount => a !== undefined);
      return {
        accounts: [...github, ...gitea],
        failures: gh.ok ? [] : [{ forge: "github", error: gh.error }],
      };
    },
  };
}
