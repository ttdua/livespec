import { fixtureKind, fixtureRelatedKind } from "#lib/features/dev-fixture/index.ts";
import type { DevExtensions } from "./dev-extensions.ts";

/** Dev-server shape: the fixture kind. */
export const devExtensions: DevExtensions = { dialogKinds: [fixtureKind, fixtureRelatedKind] };
