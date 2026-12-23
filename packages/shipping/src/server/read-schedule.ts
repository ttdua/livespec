import type { ChangeId } from "@livespec/contracts";
import { checksVerdict } from "../domain/merge-checks.ts";
import { nextReadAt } from "../domain/schedule.ts";
import type { Shipment } from "../domain/shipment.ts";

/** When each watched pull request is read next; kept in memory only. */
export type ReadSchedule = {
  /** A shipment never read, or with another stage, approval, pull request or head since, is due. */
  isDue(s: Shipment, now: Date): boolean;
  /** A failed read waits as long as one with settled checks. */
  wasRead(s: Shipment, read: boolean, now: Date): void;
  /** Forgets every change that is not in `watched`. */
  keepOnly(watched: ReadonlySet<ChangeId>): void;
};

const watchedState = (s: Shipment): string =>
  JSON.stringify([s.stage, s.requestId, s.pull?.number, s.pull?.headSha]);

export function createReadSchedule(): ReadSchedule {
  const turns = new Map<ChangeId, Readonly<{ state: string; at: Date }>>();
  return {
    isDue(s, now) {
      const turn = turns.get(s.changeId);
      return turn?.state !== watchedState(s) || turn.at.getTime() <= now.getTime();
    },
    wasRead(s, read, now) {
      const verdict = read && s.pull !== undefined ? checksVerdict(s.pull, now) : "ready";
      turns.set(s.changeId, { state: watchedState(s), at: nextReadAt(verdict, now) });
    },
    keepOnly(watched) {
      for (const id of turns.keys()) if (!watched.has(id)) turns.delete(id);
    },
  };
}
