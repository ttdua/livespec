import type { ChangeId, PhaseKind, TimelineEvents } from "@livespec/contracts";
import type { ChangeProgress } from "../../src/server/deps.ts";

type Part = "phase" | "outcomes";

/** A scripted `ChangeProgress`: answers from maps, can fail or hang the next read of a part. */
export class FakeChangeProgress implements ChangeProgress {
  readonly phaseOf = new Map<ChangeId, PhaseKind>();
  readonly outcomesOf = new Map<ChangeId, TimelineEvents>();
  /** Arguments of the `outcomes` calls. */
  readonly outcomeCalls: { changeId: ChangeId; since: Date; limit: number }[] = [];
  calls = 0;
  private readonly failing = new Set<Part>();
  private readonly hanging = new Set<Part>();
  private readonly released: ((error?: Error) => void)[] = [];

  failNext(part: Part): void {
    this.failing.add(part);
  }

  /** The next read of `part` does not answer until the returned function is called; with an error it rejects. */
  hangNext(part: Part): (error?: Error) => void {
    this.hanging.add(part);
    return (error) => {
      for (const r of this.released.splice(0)) r(error);
    };
  }

  private async gate(part: Part): Promise<void> {
    this.calls++;
    if (this.failing.delete(part)) throw new Error(`${part} unavailable`);
    if (this.hanging.delete(part))
      await new Promise<void>((resolve, reject) =>
        this.released.push((error) => (error === undefined ? resolve() : reject(error))),
      );
  }

  async phase(changeId: ChangeId): Promise<PhaseKind | undefined> {
    await this.gate("phase");
    return this.phaseOf.get(changeId);
  }

  async outcomes(changeId: ChangeId, since: Date, limit: number): Promise<TimelineEvents> {
    this.outcomeCalls.push({ changeId, since, limit });
    await this.gate("outcomes");
    return this.outcomesOf.get(changeId) ?? { events: [], truncated: false };
  }
}
