import type { SpecInit } from "#lib/features/settings/server/spec-init.ts";
import { InMemorySpecInit } from "#lib/features/settings/server/spec-init.fake.ts";

/** The dev `SpecInit`: unavailable until a variant makes it available, back to unavailable on reset. */
export interface FixtureSpecInit {
  readonly port: SpecInit;
  setAvailable(): void;
  reset(): void;
}

export function createFixtureSpecInit(): FixtureSpecInit {
  let inner = new InMemorySpecInit();
  return {
    port: { state: () => inner.state(), start: (id) => inner.start(id) },
    setAvailable: () => inner.setAvailable(),
    reset: () => {
      inner = new InMemorySpecInit();
    },
  };
}
