import {
  addUsage,
  ZERO_USAGE,
  type DeliverResult,
  type InputDelivery,
  type InputId,
  type SessionState,
  type SessionUpdate,
  type TokenUsage,
} from "@livespec/contracts";
import { turnReason } from "../domain/stop-reason.ts";
import { usageOf } from "../domain/usage-map.ts";
import { AcpRequestError, type PromptAnswer, type SteeringOutcome } from "./protocol.ts";

/** What the turn machine sends to one agent session; trace metadata is added by the caller. */
export type TurnIo = {
  prompt(blocks: readonly string[]): Promise<PromptAnswer>;
  steer(blocks: readonly string[]): Promise<SteeringOutcome>;
  cancel(): Promise<void>;
};

export type TurnOptions = {
  readonly io: TurnIo;
  /** `true` when the profile allows `_session/steering` and the agent advertises it. */
  readonly steering: boolean;
  readonly usageSource: "pi-meta" | "usage";
  /** Sent ahead of the first prompt only. */
  readonly preamble: string | undefined;
  readonly emit: (u: SessionUpdate) => void;
  readonly onSteeringLost: (error: unknown) => void;
  /** A running prompt failed; receives the JSON-RPC error code only, never the message. */
  readonly onPromptFailed: (code: number | undefined) => void;
};

type Phase = "idle" | "running" | "closed";

/**
 * Per-session turn state: one prompt in flight, an inbox of Inputs held for the turn boundary,
 * one `turn-started` and one `turn-ended` per logical turn with usage summed over its prompts.
 */
export class SessionTurns {
  readonly #o: TurnOptions;
  readonly #results = new Map<InputId, Promise<DeliverResult>>();
  #phase: Phase = "idle";
  #steering: boolean;
  #preamble: string | undefined;
  /** Inputs held for the next prompt; kept across an interrupt or a failed prompt they missed. */
  #inbox: InputDelivery[] = [];
  #usage: TokenUsage = ZERO_USAGE;
  /** The cancels of the last turn that did not fail. */
  readonly #cancels = new Set<symbol>();
  /** Interrupts so far: an Input steered before one starts no turn, however late its answer. */
  #interrupts = 0;

  constructor(o: TurnOptions) {
    this.#o = o;
    this.#steering = o.steering;
    this.#preamble = o.preamble;
  }

  state(): SessionState {
    return this.#phase;
  }

  /** Idempotent per input id: a repeated id returns the first result and sends nothing. */
  deliver(input: InputDelivery): Promise<DeliverResult> {
    const known = this.#results.get(input.inputId);
    if (known !== undefined) return known;
    const result = this.#accept(input);
    this.#results.set(input.inputId, result);
    return result;
  }

  /** Asks the agent to cancel the running prompt; the turn ends when the prompt returns. */
  async interrupt(): Promise<void> {
    if (this.#phase !== "running") return;
    // Before the cancel is sent: the prompt may return while it is on its way.
    const cancel = Symbol("cancel");
    this.#cancels.add(cancel);
    this.#interrupts += 1;
    try {
      await this.#o.io.cancel();
    } catch (error) {
      this.#cancels.delete(cancel);
      this.#interrupts -= 1;
      throw error;
    }
  }

  /** The session is closing: a running turn ends `interrupted`, nothing is emitted after. */
  close(): void {
    if (this.#phase === "running") this.#end("interrupted");
    this.#phase = "closed";
  }

  /** The agent process ended on its own: a running turn ends `failed`. */
  exit(): void {
    if (this.#phase === "running") this.#end("failed");
    this.#phase = "closed";
  }

  /** The last turn was interrupted: it takes nothing more. */
  get #interrupted(): boolean {
    return this.#cancels.size > 0;
  }

  async #accept(input: InputDelivery): Promise<DeliverResult> {
    const interrupts = this.#interrupts;
    if (this.state() === "closed") throw new Error("session is closed");
    if (this.state() === "idle") return this.#start(input);
    if (this.#steering && !this.#interrupted) {
      const outcome = await this.#steer(input);
      // Closed while the steering request was in flight: the Input is refused, not held.
      if (this.state() === "closed") throw new Error("session is closed");
      if (outcome === "steered") return "steered";
      if (outcome === "started-new-turn") return this.#deliveredOnOwnTurn();
    }
    // Steering is off, unavailable, or the agent says the turn already ended.
    if (this.state() === "idle" && this.#interrupts === interrupts) return this.#start(input);
    this.#inbox.push(input);
    return "steered";
  }

  /** The agent started a turn the pool did not prompt (D3): the Input is delivered, not held. */
  #deliveredOnOwnTurn(): "steered" {
    if (this.state() === "idle") {
      this.#o.emit({
        kind: "warning",
        message: "agent started a turn on its own for a steered Input",
      });
    }
    return "steered";
  }

  async #steer(input: InputDelivery): Promise<SteeringOutcome | "lost"> {
    try {
      return await this.#o.io.steer([input.text]);
    } catch (error) {
      // An error answer means the agent cannot steer: hold Inputs for the rest of the session.
      this.#steering = false;
      this.#o.onSteeringLost(error);
      return "lost";
    }
  }

  #start(input: InputDelivery): "started" {
    const batch = [...this.#inbox.splice(0), input];
    this.#phase = "running";
    this.#cancels.clear();
    this.#usage = ZERO_USAGE;
    this.#o.emit({ kind: "turn-started", inputIds: batch.map((i) => i.inputId) });
    const blocks = batch.map((i) => i.text);
    const preamble = this.#preamble;
    this.#preamble = undefined;
    void this.#run(preamble === undefined ? blocks : [preamble, ...blocks]);
    return "started";
  }

  async #run(first: readonly string[]): Promise<void> {
    let blocks = first;
    let held: InputDelivery[] = [];
    for (;;) {
      let answer: PromptAnswer;
      try {
        answer = await this.#o.io.prompt(blocks);
      } catch (error) {
        // A held batch the agent refused stays in the inbox for the next turn.
        this.#inbox.unshift(...held);
        if (this.#phase === "running") {
          this.#o.onPromptFailed(error instanceof AcpRequestError ? error.code : undefined);
          this.#end("failed");
        }
        return;
      }
      if (this.#phase !== "running") return;
      this.#usage = addUsage(this.#usage, usageOf(this.#o.usageSource, answer.response));
      const { reason: stopped, warning } = turnReason(answer.stopReason);
      const reason = this.#interrupted ? "interrupted" : stopped;
      if (warning !== undefined) this.#o.emit({ kind: "warning", message: warning });
      if (reason !== "completed" || this.#inbox.length === 0) {
        this.#end(reason);
        return;
      }
      // Held Inputs continue the same logical turn as the next prompt.
      held = this.#inbox.splice(0);
      blocks = held.map((i) => i.text);
    }
  }

  #end(reason: "completed" | "interrupted" | "failed"): void {
    this.#phase = "idle";
    this.#o.emit({ kind: "turn-ended", reason, usage: this.#usage });
  }
}
