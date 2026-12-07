import { domainError, err, ok, type Async, type ForgeErrorCode } from "@livespec/contracts";
import { hostOf, type Connection } from "../domain/account.ts";
import type { GhCli, TeaLogins } from "../ports.ts";

/** Reads the token from its source. No caching. */
export async function readToken(
  d: { gh: GhCli; tea: TeaLogins },
  c: Connection,
): Async<string, ForgeErrorCode> {
  if (c.forge === "github") return d.gh.readToken(c.host, c.user);
  const logins = await d.tea.list();
  const login = logins.find(
    (l) => l.name === c.teaLogin && hostOf(l.url) === c.host && l.user === c.user,
  );
  if (login === undefined)
    return err(domainError("not-found", `tea login ${c.teaLogin} not found`));
  if (login.token === "")
    return err(domainError("unauthorized", `tea login ${c.teaLogin} has no token`));
  return ok(login.token);
}
