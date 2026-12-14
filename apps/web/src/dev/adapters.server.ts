import { readProcessInput } from "@livespec/config";
import { devFixtureAdapters } from "#lib/features/dev-fixture/server/handles.ts";
// Kit emits a remote endpoint only for `.remote` files in the server graph; this keeps the
// fixture commands served on the dev server.
import "#lib/features/dev-fixture/remote/fixture.remote.ts";
import type { DevAdapters } from "./dev-extensions.ts";

/** Dev-server shape: the fixture source, attention and settings fixtures. */
export const devAdapters: DevAdapters = {
  adapters: () => devFixtureAdapters(readProcessInput().env),
};
