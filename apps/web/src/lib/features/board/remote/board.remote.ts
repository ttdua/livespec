import { error } from "@sveltejs/kit";
import { command, getRequestEvent, query, requested } from "$app/server";
import { appScope } from "#lib/server/composition/app-scope.ts";
import {
  BoardToken,
  ChangesToken,
  EventBusToken,
  ProjectsToken,
} from "#lib/server/composition/tokens.ts";
import { projectIdSchema } from "#lib/features/shell/domain.ts";
import { boardActionSchema } from "../schemas/board-action.schema.ts";
import { runBoardAction } from "../server/board-actions.ts";
import { boardProject } from "../server/board-guard.ts";
import { boardTokens } from "../server/board-tokens.ts";
import type { BoardAction } from "../domain/types.ts";

/** Live streams of one board per page; refreshed after a command so the click shows at once. */
const LIVE_LIMIT = 1;

export const getBoard = query(projectIdSchema, async (raw) => {
  const scope = getRequestEvent().locals.scope;
  const id = await boardProject(raw, scope.resolve(ProjectsToken));
  if (id === null) error(404, "Project not found");
  return scope.resolve(BoardToken).read(id);
});

/** Live token of the board; the page refreshes `getBoard` when it changes. */
export const watchBoard = query.live(projectIdSchema, async (raw) => {
  // Read the abort signal before the first await: the request event is gone afterwards.
  const abort = getRequestEvent().request.signal;
  const scope = await appScope();
  const id = await boardProject(raw, scope.resolve(ProjectsToken));
  if (id === null) error(404, "Project not found");
  return boardTokens(scope.resolve(BoardToken), scope.resolve(EventBusToken), id, abort);
});

async function act(raw: { projectId: string; changeId: string }, action: BoardAction) {
  const scope = getRequestEvent().locals.scope;
  const result = await runBoardAction(
    { projects: scope.resolve(ProjectsToken), changes: scope.resolve(ChangesToken) },
    raw,
    action,
  );
  if (!result.ok) error(result.error.status, result.error.message);
  void getBoard(result.value).refresh();
  await requested(watchBoard, LIVE_LIMIT).reconnectAll();
}

export const startChange = command(boardActionSchema, (raw) => act(raw, "start"));
export const pauseChange = command(boardActionSchema, (raw) => act(raw, "pause"));
