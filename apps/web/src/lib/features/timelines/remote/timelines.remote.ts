import { error, redirect } from "@sveltejs/kit";
import { command, getRequestEvent, query, requested } from "$app/server";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";
import { getItem, watchItems } from "#lib/features/dialogs/index.ts";
import {
  ChangesToken,
  ShapingsToken,
  TimelineActionsToken,
  TimelinesToken,
} from "#lib/server/composition/tokens.ts";
import { errorFromDomain } from "#lib/server/remote/domain-error.ts";
import type { TimelineRef } from "../domain.ts";
import {
  activityArgSchema,
  activityDetailArgSchema,
  itemPageArgSchema,
  sessionIdSchema,
  stopSessionSchema,
  threadArgSchema,
  timelineActionSchema,
  timelineRefSchema,
} from "../schemas/timeline.schema.ts";
import { itemPageUrl } from "../server/item-page.ts";

/** Live streams of one page: one per 32 open dialogs. */
const WATCH_LIMIT = 4;
const STATUS_BY_CODE = { "not-found": 404, refused: 409, "invalid-cursor": 400 };

const scope = () => getRequestEvent().locals.scope;
const timelines = () => scope().resolve(TimelinesToken);
const actions = () => scope().resolve(TimelineActionsToken);

export const getTimeline = query(timelineRefSchema, async (ref) => {
  const view = await timelines().timeline(ref);
  return view.ok ? view.value : errorFromDomain(view.error, STATUS_BY_CODE);
});

/** The newest page of a session's activity, or the one before row `before`. */
export const getActivity = query(activityArgSchema, async ({ sessionId, before }) => {
  const page = await timelines().activity(sessionId, before);
  return page.ok ? page.value : errorFromDomain(page.error, STATUS_BY_CODE);
});

export const getActivityDetail = query(activityDetailArgSchema, async ({ sessionId, seq }) => {
  const detail = await timelines().activityDetail(sessionId, seq);
  return detail.ok ? detail.value : errorFromDomain(detail.error, STATUS_BY_CODE);
});

export const getSessionInputs = query(sessionIdSchema, async (sessionId) => {
  const inputs = await timelines().inputs(sessionId);
  return inputs.ok ? inputs.value : errorFromDomain(inputs.error, STATUS_BY_CODE);
});

/** The newest page of a Shaping's thread, or the one of `cursor`. */
export const getThread = query(threadArgSchema, async ({ shapingId, cursor }) => {
  const page = await timelines().thread(shapingId, cursor);
  return page.ok ? page.value : errorFromDomain(page.error, STATUS_BY_CODE);
});

/** Redirects to the view with the item's dialog open; 404 when the project has no such item. */
export const itemPage = query(itemPageArgSchema, async (page) => {
  const s = scope();
  const deps = { changes: s.resolve(ChangesToken), shapings: s.resolve(ShapingsToken) };
  const url = await itemPageUrl(deps, page);
  if (url === undefined) error(404, "Not found");
  redirect(307, url);
});

/** Puts the timeline of `ref`, the dialog item `item` and the live versions into the response. */
async function respondWith(ref: TimelineRef, item: DialogRef): Promise<void> {
  const view = await timelines().timeline(ref);
  if (view.ok) getTimeline(ref).set(view.value);
  void getItem(item).refresh();
  await requested(watchItems, WATCH_LIMIT).reconnectAll();
}

export const runTimelineAction = command(timelineActionSchema, async ({ kind, id, action }) => {
  const ref = { kind, id };
  const done = await actions().run(ref, action);
  if (!done.ok) errorFromDomain(done.error, STATUS_BY_CODE);
  await respondWith(ref, ref);
});

export const stopSession = command(stopSessionSchema, async ({ sessionId }) => {
  const stopped = await actions().stop(sessionId);
  if (!stopped.ok) errorFromDomain(stopped.error, STATUS_BY_CODE);
  await respondWith(stopped.value, { kind: "session", id: sessionId });
});
