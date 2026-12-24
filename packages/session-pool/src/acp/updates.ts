import type { FileDiff, SessionUpdate } from "@livespec/contracts";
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

type ToolCall = {
  readonly name: string;
  readonly diffs: readonly FileDiff[];
  readonly output: string | undefined;
};

/**
 * Maps agent updates to port updates, remembering per running call its title and the latest
 * non-empty diffs and output: some agents send the content first and none with the end.
 */
export class ToolCalls {
  readonly #calls = new Map<string, ToolCall>();

  map(u: AgentUpdate): SessionUpdate | undefined {
    if (u.kind === "message") return u;
    const known = this.#calls.get(u.id);
    const call: ToolCall = {
      name: u.title ?? known?.name ?? u.id,
      diffs: u.diffs.length > 0 ? u.diffs : (known?.diffs ?? []),
      output: u.output ?? known?.output,
    };
    if (u.status === "completed" || u.status === "failed") {
      this.#calls.delete(u.id);
      return ended(call, u.status);
    }
    this.#calls.set(u.id, call);
    // The first sight of a call is its start; later progress updates are not reported.
    return known === undefined
      ? { kind: "tool-call", name: call.name, status: "started" }
      : undefined;
  }
}

/** A failed call reports no diff: its edit was not applied. */
function ended(call: ToolCall, status: "completed" | "failed"): SessionUpdate {
  const diffs = status === "completed" && call.diffs.length > 0 ? call.diffs : undefined;
  return {
    kind: "tool-call",
    name: call.name,
    status,
    ...(diffs === undefined ? {} : { diffs }),
    ...(call.output === undefined ? {} : { output: call.output }),
  };
}
