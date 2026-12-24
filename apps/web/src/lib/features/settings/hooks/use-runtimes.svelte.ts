import {
  addRuntime,
  checkRuntime,
  editRuntime,
  getWorkerPool,
  switchRuntime,
} from "../remote/worker-pool.remote.ts";
import { runtimeAddSchema, runtimeEditSchema } from "../schemas/worker-pool.schema.ts";
import { coveredForm } from "./pool-mutations.ts";

export type RuntimeAddHandle = typeof addRuntime;
export type RuntimeEditHandle = ReturnType<typeof editRuntime.for>;
export type RuntimeCheckHandle = ReturnType<typeof checkRuntime.for>;
export type RuntimeSwitchHandle = ReturnType<typeof switchRuntime.for>;

export interface Runtimes {
  readonly pool: ReturnType<typeof getWorkerPool>;
  /** The last runtime a row form found removed, with the refusal; `null` when none was. */
  readonly vanished: { readonly id: string; readonly message: string } | null;
  readonly add: RuntimeAddHandle;
  /** A new instance key for one opening of the edit form of `agentId`. */
  opening(agentId: string): string;
  /** The edit form of one opening, so a later opening starts from the stored values. */
  edit(agentId: string, opening: string): RuntimeEditHandle;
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
    return this.#vanished;
  }

  get add() {
    return coveredForm(addRuntime.preflight(runtimeAddSchema));
  }

  opening = (agentId: string): string => `${agentId}#${++openings}`;

  edit = (agentId: string, opening: string): RuntimeEditHandle =>
    coveredForm(editRuntime.for(opening).preflight(runtimeEditSchema), this.#row(agentId));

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
