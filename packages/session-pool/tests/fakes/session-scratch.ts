import { err, ok, type DomainError, type SessionId } from "@livespec/contracts";
import type { ScratchOwner, SessionScratch } from "../../src/scratch/session-scratch.ts";

export type ScratchCall =
  | { readonly method: "prepare" | "reopen"; readonly owner: ScratchOwner }
  | { readonly method: "remove"; readonly id: SessionId }
  | { readonly method: "sweep"; readonly keep: (id: SessionId) => Promise<boolean> };

export type RecordingScratch = SessionScratch & {
  /** Every call, in call order. */
  readonly calls: ScratchCall[];
  /** While set, `prepare` and `reopen` fail with it. */
  failure: DomainError<"scratch-failed"> | undefined;
  /** The warnings of every place answered from now on. */
  warnings: readonly string[];
  /** Keeps later calls of `method` waiting until the returned function is called. */
  hold(method: "prepare" | "remove"): () => void;
};

const SCRATCH = "/projects/.livespec/00000000/session";

/** A scratch that touches no disk; every session works in its `cwd`. */
export function recordingScratch(): RecordingScratch {
  const held = new Map<"prepare" | "remove", Promise<void>>();

  const place = (owner: ScratchOwner) => {
    if (fake.failure !== undefined) return err(fake.failure);
    return ok({
      cwd: owner.cwd,
      confinement: {
        lockedPaths: ["/projects", "/data"],
        scratch: SCRATCH,
        tmp: `${SCRATCH}/tmp`,
        writablePaths: [],
        writableFiles: [],
      },
      warnings: fake.warnings,
    });
  };

  const fake: RecordingScratch = {
    calls: [],
    failure: undefined,
    warnings: [],
    hold(method) {
      const gate = Promise.withResolvers<void>();
      held.set(method, gate.promise);
      return () => {
        held.delete(method);
        gate.resolve();
      };
    },
    async prepare(owner) {
      fake.calls.push({ method: "prepare", owner });
      await held.get("prepare");
      return place(owner);
    },
    async reopen(owner) {
      fake.calls.push({ method: "reopen", owner });
      return place(owner);
    },
    async remove(id) {
      fake.calls.push({ method: "remove", id });
      await held.get("remove");
    },
    async sweep(keep) {
      fake.calls.push({ method: "sweep", keep });
    },
  };
  return fake;
}
