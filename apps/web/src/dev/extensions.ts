import {
  fixtureKind,
  fixtureLiveKind,
  fixtureRelatedKind,
} from "#lib/features/dev-fixture/index.ts";
import type { DevExtensions } from "./dev-extensions.ts";

/** Dev-server shape: the fixture kinds. */
export const devExtensions: DevExtensions = {
  dialogKinds: [fixtureKind, fixtureRelatedKind, fixtureLiveKind],
};
