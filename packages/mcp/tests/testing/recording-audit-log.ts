import type { AuditLog, AuditRecord } from "../../src/ports.ts";

export class RecordingAuditLog implements AuditLog {
  readonly records: AuditRecord[] = [];
  #failure: Error | undefined;

  failNext(error: Error): void {
    this.#failure = error;
  }

  async record(r: AuditRecord): Promise<void> {
    if (this.#failure !== undefined) {
      const error = this.#failure;
      this.#failure = undefined;
      throw error;
    }
    this.records.push(r);
  }
}
