import type { SessionUpdate } from "@livespec/contracts";
import type { AgentUpdate } from "./protocol.ts";

/** Updates kept for the first subscriber; the oldest are dropped beyond this bound. */
const EARLY_LIMIT = 100;

/**
 * Fans updates out to subscribers. Updates emitted before the first subscriber (creation
 * warnings) are kept, bounded, and handed to it, since a session can only be subscribed once
 * created. `mute` silences the hub for good (dispose).
 */
export class UpdateHub {
  readonly #listeners = new Set<(u: SessionUpdate) => void>();
  #early: SessionUpdate[] | undefined = [];
  #muted = false;

  emit(u: SessionUpdate): void {
    if (this.#muted) return;
    if (this.#early !== undefined) {
      this.#early.push(u);
      if (this.#early.length > EARLY_LIMIT) this.#early.shift();
    }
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

  mute(): void {
    this.#muted = true;
    this.#listeners.clear();
  }
}

/** Maps agent updates to port updates, remembering tool titles across tool-call updates. */
export class ToolTitles {
  readonly #titles = new Map<string, string>();

  map(u: AgentUpdate): SessionUpdate | undefined {
    if (u.kind !== "tool-call") return u;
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
