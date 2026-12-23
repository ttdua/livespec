import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import {
  SPEC_INIT_UNAVAILABLE,
  type SpecInit,
  type SpecInitState,
} from "#lib/features/settings/server/spec-init.ts";

type OpenChange = { id: string; name: string };

/** In-memory `SpecInit` for tests and the dev adapters; unavailable until `setAvailable`. */
export class InMemorySpecInit implements SpecInit {
  readonly started: ProjectId[] = [];
  #available = false;
  #open: OpenChange | null = null;

  /** Makes spec init available; `open` is an already open spec-init change, if any. */
  setAvailable(open: OpenChange | null = null): void {
    this.#available = true;
    this.#open = open;
  }

  async state(): Promise<SpecInitState> {
    return this.#available
      ? { available: true, openChange: this.#open }
      : { available: false, reason: SPEC_INIT_UNAVAILABLE };
  }

  async start(projectId: ProjectId): Async<OpenChange, "unavailable" | "already-open"> {
    if (!this.#available) return err(domainError("unavailable", SPEC_INIT_UNAVAILABLE));
    if (this.#open !== null) return err(domainError("already-open", "spec init is already open"));
    this.started.push(projectId);
    this.#open = { id: `spec-init-${this.started.length}`, name: "spec-init-fixture" };
    return ok(this.#open);
  }
}
