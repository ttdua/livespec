import type { SessionUpdate } from "@livespec/contracts";
import type { AgentUpdate } from "./protocol.ts";

/**
 * Fans updates out to subscribers. Updates emitted before the first subscriber (creation
 * warnings) are kept and handed to it, since a session can only be subscribed once created.
 */
export class UpdateHub {
  readonly #listeners = new Set<(u: SessionUpdate) => void>();
  #early: SessionUpdate[] | undefined = [];

  emit(u: SessionUpdate): void {
    if (this.#early !== undefined) this.#early.push(u);
    for (const f of this.#listeners) f(u);
  }

  subscribe(f: (u: SessionUpdate) => void): () => void {
    this.#listeners.add(f);
    const early = this.#early ?? [];
    this.#early = undefined;
    for (const u of early) f(u);
    return () => {
      this.#listeners.delete(f);
    };
  }
}

/** Maps agent updates to port updates, remembering tool titles across tool-call updates. */
export class ToolTitles {
  readonly #titles = new Map<string, string>();

  map(u: AgentUpdate): SessionUpdate | undefined {
    if (u.kind === "message") return u;
    const known = this.#titles.get(u.id);
    const name = u.title ?? known ?? u.id;
    this.#titles.set(u.id, name);
    if (u.status === "completed" || u.status === "failed") {
      this.#titles.delete(u.id);
      return { kind: "tool-call", name, status: u.status };
    }
    // The first sight of a call is its start; later progress updates are not reported.
    return known === undefined ? { kind: "tool-call", name, status: "started" } : undefined;
  }
}
