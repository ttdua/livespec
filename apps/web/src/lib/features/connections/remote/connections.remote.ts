import { getRequestEvent, command, form, query } from "$app/server";
import { invalid } from "@sveltejs/kit";
import { appScope } from "#lib/server/composition/app-scope.ts";
import { ConnectionsViewToken, EventBusToken } from "#lib/server/composition/tokens.ts";
import { accountRefSchema } from "../schemas/account-ref.schema.ts";
import { connectSchema } from "../schemas/connect.schema.ts";
import { connectionVersions } from "../server/connection-versions.ts";

const view = () => getRequestEvent().locals.scope.resolve(ConnectionsViewToken);

export const getConnections = query(() => view().list());

export const getAccounts = query(() => view().accounts());

export const connectAccount = form(connectSchema, async ({ account }, issue) => {
  const connected = await view().connect(account);
  if (!connected.ok) invalid(issue.account(connected.error.code));
  void getConnections().refresh();
  void getAccounts().refresh();
  return { checkFailure: connected.value.checkFailure };
});

export const checkConnection = command(accountRefSchema, async (ref) => {
  const checked = await view().check(ref);
  getConnections().set(checked.list);
  return { failure: checked.failure };
});

export const connectionsVersion = query.live(async () => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const scope = await appScope();
  return connectionVersions(
    scope.resolve(ConnectionsViewToken),
    scope.resolve(EventBusToken),
    abort,
  );
});
