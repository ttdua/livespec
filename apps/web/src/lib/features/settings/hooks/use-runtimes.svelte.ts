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
  readonly add: RuntimeAddHandle;
  /** A new instance key for one opening of the edit form of `agentId`. */
  opening(agentId: string): string;
  /** The edit form of one opening, so a later opening starts from the stored values. */
  edit(opening: string): RuntimeEditHandle;
  check(agentId: string): RuntimeCheckHandle;
  toggle(agentId: string): RuntimeSwitchHandle;
}

let openings = 0;

export function useRuntimes(): Runtimes {
  return {
    get pool() {
      return getWorkerPool();
    },
    get add() {
      return coveredForm(addRuntime.preflight(runtimeAddSchema));
    },
    opening: (agentId) => `${agentId}#${++openings}`,
    edit: (opening) => coveredForm(editRuntime.for(opening).preflight(runtimeEditSchema)),
    check: (agentId) => coveredForm(checkRuntime.for(agentId)),
    toggle: (agentId) => coveredForm(switchRuntime.for(agentId)),
  };
}
