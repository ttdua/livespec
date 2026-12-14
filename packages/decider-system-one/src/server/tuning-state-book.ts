import type { ProjectMode, TuningParameter } from "@livespec/contracts";
import type { TuningState } from "../domain/tuning/types.ts";

type Clearable = "pending" | "drift" | "awaitingCheck" | "rejectedMargin" | "lastRefused";

/** `state` without the listed optional fields. */
export function without(state: TuningState, keys: readonly Clearable[]): TuningState {
  const copy: { -readonly [K in keyof TuningState]: TuningState[K] } = { ...state };
  for (const key of keys) delete copy[key];
  return copy;
}

const keyOf = (parameter: TuningParameter, mode: ProjectMode): string =>
  JSON.stringify([parameter, mode]);

/** The tuning states read at the start of a write, and the ones the write changed. */
export class StateBook {
  readonly #states = new Map<string, TuningState>();
  readonly #touched = new Set<string>();

  constructor(states: readonly TuningState[]) {
    for (const s of states) this.#states.set(keyOf(s.parameter, s.mode), s);
  }

  get(parameter: TuningParameter, mode: ProjectMode): TuningState {
    return this.#states.get(keyOf(parameter, mode)) ?? { parameter, mode };
  }

  update(
    parameter: TuningParameter,
    mode: ProjectMode,
    fn: (state: TuningState) => TuningState,
  ): void {
    const key = keyOf(parameter, mode);
    this.#states.set(key, fn(this.get(parameter, mode)));
    this.#touched.add(key);
  }

  /** The states updated since construction, to upsert. */
  changed(): readonly TuningState[] {
    return [...this.#touched].flatMap((key) => {
      const state = this.#states.get(key);
      return state === undefined ? [] : [state];
    });
  }
}
