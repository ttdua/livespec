import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import type { TimelineScenario } from "../../../apps/web/src/lib/features/dev-fixture/schemas/timeline-seed.ts";
import { seed } from "./remote-bridge.ts";

const seededTimelineSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededTimeline = v.InferOutput<typeof seededTimelineSchema>;

/** What `driveSession` does in order; `path` of a diff may be absolute or relative. */
export type SessionStep =
  | { kind: "start-turn" }
  | { kind: "finish-turn" }
  | { kind: "acknowledge"; line: string }
  | { kind: "message"; text: string }
  | {
      kind: "tool-call";
      name: string;
      status: "started" | "completed" | "failed";
      diffs?: { path: string; oldText?: string; newText: string }[];
      output?: string;
    };

/** Seeds one timeline scenario; call `resetFixture` before seeding another one. */
export async function seedTimeline(
  screen: WebScreen,
  scenario: TimelineScenario,
): Promise<SeededTimeline> {
  return v.parse(seededTimelineSchema, await seed(screen, "seedTimeline", { scenario }));
}

/** The seeded id called `name`; throws when the scenario has none. */
export function idOf({ ids }: Pick<SeededTimeline, "ids">, name: string): string {
  const id = ids[name];
  if (id === undefined) throw new Error(`no seeded id ${name}`);
  return id;
}

/** Drives the scripted agent of a seeded session; each step is stored when this resolves. */
export async function driveSession(
  screen: WebScreen,
  sessionId: string,
  updates: readonly SessionStep[],
): Promise<void> {
  await seed(screen, "driveSession", { sessionId, updates });
}

export async function driveChange(
  screen: WebScreen,
  changeId: string,
  to: "next-phase" | "merge",
): Promise<void> {
  await seed(screen, "driveChange", { changeId, to });
}

export async function driveShaping(
  screen: WebScreen,
  shapingId: string,
  progress: string,
): Promise<void> {
  await seed(screen, "driveShaping", { shapingId, progress });
}

/** Opens a blocking question about the Shaping, citing the change. */
export async function shapingOpenRequest(
  screen: WebScreen,
  input: { projectId: string; shapingId: string; changeId: string },
): Promise<void> {
  await seed(screen, "shapingOpenRequest", input);
}

/** Timeline service reads since the last reset; a delta of two calls proves what an action cost. */
export async function timelineReads(screen: WebScreen): Promise<number> {
  const calls = v.object({ reads: v.number(), versions: v.number() });
  return v.parse(calls, await seed(screen, "timelineCalls")).reads;
}
