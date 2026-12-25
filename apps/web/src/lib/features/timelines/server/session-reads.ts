import { domainError, err, ok, parseId, type Async, type SessionId } from "@livespec/contracts";
import type { InputQueue } from "@livespec/inputs";
import type { OrchestratorService } from "@livespec/orchestrator";
import { lineDiff } from "@livespec/session-pool";
import type {
  ActivityRow,
  SessionPool,
  SessionView,
  ToolDetail,
} from "@livespec/session-pool/server";
import type { ShapingsService } from "@livespec/shapings";
import {
  inputView,
  type ActivityDetailView,
  type ActivityPage,
  type InputView,
  type ThreadPage,
} from "../domain.ts";

export const ACTIVITY_PAGE_SIZE = 50;
export const THREAD_PAGE_SIZE = 30;

/** Paged and lazy reads of the session dialog, and the thread of a Shaping. */
export type SessionReads = {
  /** The newest rows, those before `before` when given. */
  activity(id: string, before?: number): Async<ActivityPage, "not-found">;
  /** The diffs and output of one activity row; `not-found` also for a row that has none. */
  activityDetail(id: string, seq: number): Async<ActivityDetailView, "not-found">;
  inputs(id: string): Async<readonly InputView[], "not-found">;
  thread(shapingId: string, cursor?: string): Async<ThreadPage, "not-found" | "invalid-cursor">;
};

export type SessionReadsDeps = {
  pool: Pick<SessionPool, "session" | "latestActivity" | "activityDetail">;
  inputs: Pick<InputQueue, "list">;
  shapings: Pick<ShapingsService, "get">;
  orchestrator: Pick<OrchestratorService, "listMessages">;
};

const notFound = (message: string) => err(domainError("not-found", message));

const activityRow = ({
  seq,
  kind,
  text,
  at,
  summary,
}: ActivityRow): ActivityPage["rows"][number] => ({
  seq,
  kind,
  text,
  at: at.toISOString(),
  ...(summary === undefined ? {} : { summary }),
});

const detailView = ({ diffs, omittedDiffs, output }: ToolDetail): ActivityDetailView => ({
  files: diffs.map((d) => ({ path: d.path, cut: d.cut, lines: lineDiff(d.oldText, d.newText) })),
  omittedDiffs,
  ...(output === undefined ? {} : { output }),
});

export function createSessionReads(deps: SessionReadsDeps): SessionReads {
  const { pool, inputs, shapings, orchestrator } = deps;

  async function sessionOf(raw: string): Promise<SessionView | undefined> {
    const id = parseId("session", raw);
    return id.ok ? pool.session(id.value) : undefined;
  }

  /** One row more than a page tells whether older ones exist. */
  async function newestRows(id: SessionId, before: number | undefined) {
    const rows = await pool.latestActivity(id, {
      limit: ACTIVITY_PAGE_SIZE + 1,
      ...(before === undefined ? {} : { before }),
    });
    return { rows: rows.slice(-ACTIVITY_PAGE_SIZE), hasOlder: rows.length > ACTIVITY_PAGE_SIZE };
  }

  return {
    async activity(raw, before) {
      const session = await sessionOf(raw);
      if (session === undefined) return notFound("session not found");
      const { rows, hasOlder } = await newestRows(session.id, before);
      return ok({ version: session.activityVersion, rows: rows.map(activityRow), hasOlder });
    },

    async activityDetail(raw, seq) {
      const id = parseId("session", raw);
      const detail = id.ok ? await pool.activityDetail(id.value, seq) : undefined;
      return detail === undefined ? notFound("activity detail not found") : ok(detailView(detail));
    },

    async inputs(raw) {
      const session = await sessionOf(raw);
      if (session === undefined) return notFound("session not found");
      return ok((await inputs.list({ sessionId: session.id })).map(inputView));
    },

    async thread(raw, cursor) {
      const id = parseId("shaping", raw);
      const shaping = id.ok ? await shapings.get(id.value) : undefined;
      if (shaping?.ok !== true) return notFound("Shaping not found");
      const page = await orchestrator.listMessages(shaping.value.projectId, {
        limit: THREAD_PAGE_SIZE,
        thread: { kind: "shaping", id: shaping.value.id },
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (!page.ok) {
        return err(domainError("invalid-cursor", "the cursor is not a message page"));
      }
      const { entries, next } = page.value;
      return ok({
        messages: entries.toReversed().map(({ message }) => ({
          id: message.id,
          author: message.author === "user" ? "you" : message.author,
          text: message.text,
          at: message.at.toISOString(),
        })),
        ...(next === undefined ? {} : { next }),
      });
    },
  };
}
