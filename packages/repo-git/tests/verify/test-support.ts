import {
  domainError,
  err,
  ok,
  redactAndTail,
  type Async,
  type VerifyOutcome,
  type VerifyPort,
  type VerifyRequest,
} from "@livespec/contracts";
import type { SignalInput, SignalSink } from "../../src/verify/signal.ts";

/** Test `VerifyPort`: reports scripted chunks through `onOutput`, then resolves once released. */
export class ChunkingVerify implements VerifyPort {
  readonly calls: VerifyRequest[] = [];
  readonly #chunks: readonly string[];
  readonly #outcome: VerifyOutcome;
  #release: () => void = () => {};
  readonly #gate: Promise<void>;

  constructor(chunks: readonly string[], outcome?: VerifyOutcome, held = false) {
    this.#chunks = chunks;
    this.#outcome = outcome ?? {
      kind: "green",
      exitCode: 0,
      durationMs: 1,
      outputTail: chunks.join(""),
    };
    this.#gate = held ? new Promise((resolve) => (this.#release = resolve)) : Promise.resolve();
  }

  release(): void {
    this.#release();
  }

  async run(req: VerifyRequest): Promise<VerifyOutcome> {
    this.calls.push(req);
    let seen = "";
    for (const chunk of this.#chunks) {
      seen += chunk;
      req.onOutput?.(redactAndTail(seen, req.secrets));
    }
    await this.#gate;
    return { ...this.#outcome, outputTail: redactAndTail(this.#outcome.outputTail, req.secrets) };
  }
}

/** Wraps a port so every run waits until `release()`; counts the runs it received. */
export class GatedVerify implements VerifyPort {
  runs = 0;
  #release: () => void = () => {};
  readonly #gate = new Promise<void>((resolve) => (this.#release = resolve));

  constructor(private readonly inner: VerifyPort) {}

  release(): void {
    this.#release();
  }

  async run(req: VerifyRequest): Promise<VerifyOutcome> {
    this.runs++;
    await this.#gate;
    return this.inner.run(req);
  }
}

/** Port that streams and returns the raw output, secrets included: the runner must redact. */
export class LeakyVerify implements VerifyPort {
  constructor(private readonly raw: string) {}

  async run(req: VerifyRequest): Promise<VerifyOutcome> {
    req.onOutput?.(this.raw);
    return { kind: "green", exitCode: 0, durationMs: 1, outputTail: this.raw };
  }
}

export type SignalMode = "ok" | "invalid" | "throw";

/** Fake `SignalSink` that records its calls and can fail on demand. */
export class FakeSignals implements SignalSink {
  readonly inputs: SignalInput[] = [];
  mode: SignalMode = "ok";
  /** When set, `enqueue` waits for it. */
  gate: Promise<void> | undefined;

  async enqueue(raw: SignalInput): Async<unknown, string> {
    this.inputs.push(raw);
    await this.gate;
    if (this.mode === "throw") throw new Error("queue down");
    if (this.mode === "invalid") return err(domainError("invalid-input", "refused"));
    return ok(undefined);
  }
}
