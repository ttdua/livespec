import { domainError, err, type DomainError, type Result } from "@livespec/contracts";

/** Scripted failures of a fake, each used once: `fail` throws, `refuse` returns an error result. */
export class Faults {
  readonly #thrown = new Map<string, number>();
  readonly #refused = new Map<string, DomainError<string>[]>();

  fail(method: string, times = 1): void {
    this.#thrown.set(method, (this.#thrown.get(method) ?? 0) + times);
  }

  refuse(method: string, code: string, details?: Record<string, unknown>): void {
    const error = domainError(code, `scripted refusal ${code}`, details);
    this.#refused.set(method, [...(this.#refused.get(method) ?? []), error]);
  }

  check(method: string): void {
    const left = this.#thrown.get(method) ?? 0;
    if (left === 0) return;
    this.#thrown.set(method, left - 1);
    throw new Error(`scripted failure of ${method}`);
  }

  refusal(method: string): Result<never, DomainError<string>> | undefined {
    const error = this.#refused.get(method)?.shift();
    return error && err(error);
  }

  /** Runs `work` unless `method` is scripted to throw, turning the throw into a rejection. */
  async run<T>(method: string, work: () => T): Promise<T> {
    this.check(method);
    return work();
  }
}
