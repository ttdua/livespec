import {
  addRuntime,
  checkRuntime,
  editRuntime,
  getWorkerPool,
  switchRuntime,
} from "../remote/worker-pool.remote.ts";
import { stillVanished } from "../domain/format.ts";
import { runtimeAddSchema, runtimeEditSchema } from "../schemas/worker-pool.schema.ts";
import { coveredForm } from "./pool-mutations.ts";

export type RuntimeAddHandle = typeof addRuntime;
export type RuntimeEditHandle = ReturnType<typeof editRuntime.for>;
export type RuntimeCheckHandle = ReturnType<typeof checkRuntime.for>;
export type RuntimeSwitchHandle = ReturnType<typeof switchRuntime.for>;

export interface Runtimes {
  readonly pool: ReturnType<typeof getWorkerPool>;
  /** A runtime a row form found removed and the list no longer holds, with the refusal. */
  readonly vanished: { readonly id: string; readonly message: string } | null;
  readonly add: RuntimeAddHandle;
  /** A new instance key for one opening of the edit form of `agentId`. */
  opening(agentId: string): string;
  /** The edit form of one opening; `saved` is called with that opening after an accepted save. */
  edit(agentId: string, opening: string, saved: (opening: string) => void): RuntimeEditHandle;
  check(agentId: string): RuntimeCheckHandle;
  toggle(agentId: string): RuntimeSwitchHandle;
}

let openings = 0;

class RuntimesState implements Runtimes {
  #vanished = $state.raw<Runtimes["vanished"]>(null);

  get pool() {
    return getWorkerPool();
  }

  get vanished() {
    return stillVanished(this.#vanished, this.pool.current?.runtimes);
  }

  get add() {
    return coveredForm(addRuntime.preflight(runtimeAddSchema));
  }

  opening = (agentId: string): string => `${agentId}#${++openings}`;

  edit = (agentId: string, opening: string, saved: (opening: string) => void): RuntimeEditHandle =>
    coveredForm(editRuntime.for(opening).preflight(runtimeEditSchema), {
      ...this.#row(agentId),
      saved: () => saved(opening),
    });

  check = (agentId: string): RuntimeCheckHandle =>
    coveredForm(checkRuntime.for(agentId), this.#row(agentId));

  toggle = (agentId: string): RuntimeSwitchHandle =>
    coveredForm(switchRuntime.for(agentId), this.#row(agentId));

  #row(id: string) {
    return {
      gone: (message: string) => {
        this.#vanished = { id, message };
      },
    };
  }
}

export function useRuntimes(): Runtimes {
  return new RuntimesState();
}
