import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import { REMOTE, callRemote, failureOf } from "./remote-bridge.ts";

const BOARD_REMOTE = "/src/lib/features/board/remote/board.remote.ts";

type SignalReason = { code: string; detail?: string };

export type BoardScenario =
  | "flow-order"
  | "phases-only"
  | "closed"
  | "ordering"
  | "reasons"
  | "actions"
  | "shapings"
  | "count"
  | "missing-pack"
  | "two-reviews"
  | "linked-issue";

const seededBoardSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededBoard = v.InferOutput<typeof seededBoardSchema>;

export async function seedBoard(
  screen: WebScreen,
  scenario: BoardScenario,
  count?: number,
): Promise<SeededBoard> {
  const arg = count === undefined ? { scenario } : { scenario, count };
  return v.parse(seededBoardSchema, await callRemote(screen, REMOTE, "seedBoard", arg));
}

export async function setBoardSignal(
  screen: WebScreen,
  target: { projectId: string; changeId?: string; shapingId?: string; reasons: SignalReason[] },
): Promise<void> {
  await callRemote(screen, REMOTE, "setBoardSignal", target);
}

/** Gives a change a shipping problem and publishes only `shipment.changed`. */
export async function setShippingProblem(
  screen: WebScreen,
  input: { projectId: string; changeId: string; message: string },
): Promise<void> {
  await callRemote(screen, REMOTE, "setShippingProblem", input);
}

export async function linkBoardIssue(
  screen: WebScreen,
  input: { projectId: string; changeId: string; issue: number },
): Promise<void> {
  await callRemote(screen, REMOTE, "linkBoardIssue", input);
}

/** Creates a not-started change with a unique key; returns its id. */
export async function addBoardChange(
  screen: WebScreen,
  projectId: string,
  name: string,
): Promise<string> {
  return v.parse(
    v.string(),
    await callRemote(screen, REMOTE, "addBoardChange", { projectId, name }),
  );
}

export async function boardCalls(screen: WebScreen): Promise<{ reads: number; versions: number }> {
  return v.parse(
    v.object({ reads: v.number(), versions: v.number() }),
    await callRemote(screen, REMOTE, "boardCalls"),
  );
}

const boardRowSchema = v.object({ name: v.string(), updatedAt: v.string() });

const boardViewSchema = v.object({
  changes: v.array(v.object({ rows: v.array(boardRowSchema) })),
});

/** The ISO `updatedAt` of the change row `name`, read through `getBoard` in the screen. */
export async function boardRowUpdatedAt(
  screen: WebScreen,
  projectId: string,
  name: string,
): Promise<string> {
  const board = v.parse(
    boardViewSchema,
    await callRemote(screen, BOARD_REMOTE, "getBoard", projectId),
  );
  const row = board.changes.flatMap((g) => g.rows).find((r) => r.name === name);
  if (row === undefined) throw new Error(`no board row ${name}`);
  return row.updatedAt;
}

/**
 * Calls the board remote `name` (`getBoard`, `startChange`, `pauseChange`) from the page; resolves
 * to the rejection's status and message, or null when the call succeeds.
 */
export async function boardFailure(
  screen: WebScreen,
  name: "getBoard" | "startChange" | "pauseChange",
  arg: string | { projectId: string; changeId: string },
): Promise<{ status: unknown; message: unknown } | null> {
  return failureOf(screen, BOARD_REMOTE, name, arg);
}
