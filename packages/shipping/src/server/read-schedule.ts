import type { ChangeId } from "@livespec/contracts";
import { checksVerdict, type ChecksVerdict } from "../domain/merge-checks.ts";
import { nextReadAt } from "../domain/schedule.ts";
import type { Shipment } from "../domain/shipment.ts";

/** When each watched pull request is read next and what its checks last answered; in memory only. */
export type ReadSchedule = {
  /**
   * A shipment never read, or with another stage, approval, pull request, pull request state or head
   * since, is due.
   */
  isDue(s: Shipment, now: Date): boolean;
  /**
   * `s` is the shipment as stored after the read; a failed read and a pull request that is not open
   * wait as long as one with settled checks. True when its checks answer otherwise than at the last
   * read of the same stage, approval, pull request, pull request state and head.
   */
  wasRead(s: Shipment, read: boolean, now: Date): boolean;
  /** Forgets every change that is not in `watched`. */
  keepOnly(watched: ReadonlySet<ChangeId>): void;
};

const watchedState = (s: Shipment): string =>
  JSON.stringify([s.stage, s.requestId, s.pull?.number, s.pull?.state, s.pull?.headSha]);

type Turn = Readonly<{ state: string; at: Date; answer?: ChecksVerdict }>;

export function createReadSchedule(): ReadSchedule {
  const turns = new Map<ChangeId, Turn>();
  return {
    isDue(s, now) {
      const turn = turns.get(s.changeId);
      return turn?.state !== watchedState(s) || turn.at.getTime() <= now.getTime();
    },
    wasRead(s, read, now) {
      const state = watchedState(s);
      const turn = turns.get(s.changeId);
      const last = turn?.state === state ? turn.answer : undefined;
      const answer = s.pull === undefined ? undefined : checksVerdict(s.pull, now);
      turns.set(s.changeId, {
        state,
        at: nextReadAt(read && s.pull?.state === "open" ? (answer ?? "ready") : "ready", now),
        ...(answer === undefined ? {} : { answer }),
      });
      return last !== undefined && answer !== last;
    },
    keepOnly(watched) {
      for (const id of turns.keys()) if (!watched.has(id)) turns.delete(id);
    },
  };
}
