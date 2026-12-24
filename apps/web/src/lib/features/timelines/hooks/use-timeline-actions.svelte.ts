import { activeWatches, dialogMutations } from "#lib/features/dialogs/index.ts";
import { refusalOf, type ActionId, type TimelineRef } from "../domain.ts";
import { runTimelineAction, stopSession } from "../remote/timelines.remote.ts";

export type RunningAction = ActionId | "stop";

export interface TimelineActionsHook {
  /** The action being run; another one is ignored meanwhile. */
  readonly running: RunningAction | undefined;
  /** Why the last action failed; cleared when the next one starts. */
  readonly refusal: string | undefined;
  /** Runs an action of a change or Shaping; its failure shows in `refusal`. */
  run(ref: TimelineRef, action: ActionId): Promise<void>;
  /** Stops a subagent session; its failure shows in `refusal`. */
  stop(sessionId: string): Promise<void>;
}

class TimelineActionsState implements TimelineActionsHook {
  #running = $state<RunningAction | undefined>();
  #refusal = $state<string | undefined>();

  get running(): RunningAction | undefined {
    return this.#running;
  }

  get refusal(): string | undefined {
    return this.#refusal;
  }

  run = ({ kind, id }: TimelineRef, action: ActionId): Promise<void> =>
    this.#send(action, () => runTimelineAction({ kind, id, action }).updates(...activeWatches()));

  stop = (sessionId: string): Promise<void> =>
    this.#send("stop", () => stopSession({ sessionId }).updates(...activeWatches()));

  async #send(action: RunningAction, command: () => Promise<void>): Promise<void> {
    if (this.#running !== undefined) return;
    this.#running = action;
    this.#refusal = undefined;
    try {
      await dialogMutations.run("stack", command, () => undefined);
    } catch (cause) {
      this.#refusal = refusalOf(cause);
    } finally {
      this.#running = undefined;
    }
  }
}

/** The actions of one dialog, one at a time. */
export function useTimelineActions(): TimelineActionsHook {
  return new TimelineActionsState();
}
