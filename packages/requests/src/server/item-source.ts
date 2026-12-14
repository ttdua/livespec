import type { DomainEvent, EventType, RequestId } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "@livespec/references/server";
import type { Kysely } from "kysely";
import { sqliteRequestRepository } from "../store/request-repository.ts";
import type { RequestsTables } from "../store/schema.ts";

const REQUEST_EVENTS = [
  "request.opened",
  "request.answered",
  "request.revised",
  "request.changes-requested",
  "request.withdrawn",
] as const satisfies readonly EventType[];

type RequestEvent = Extract<DomainEvent, { type: (typeof REQUEST_EVENTS)[number] }>;

const REQUEST_EVENT_SET: ReadonlySet<EventType> = new Set(REQUEST_EVENTS);
const isRequestEvent = (e: DomainEvent): e is RequestEvent => REQUEST_EVENT_SET.has(e.type);

async function read(db: Kysely<RequestsTables>, event: DomainEvent): Promise<readonly IndexOp[]> {
  if (!isRequestEvent(event)) return [];
  const id: RequestId = event.payload.requestId;
  const request = await sqliteRequestRepository(db).get(id);
  if (request === undefined) return [{ op: "remove", kind: "request", id }];
  const { content, state } = request;
  return [
    {
      op: "upsert",
      item: {
        kind: "request",
        id,
        version: request.version,
        title: content.ask,
        path: "",
        text: [content.whyNow, ...content.options.map((o) => o.label)].join("\n"),
        state: state.stage,
        open: state.stage === "open",
        updatedAt: event.occurredAt,
      },
    },
  ];
}

/** Makes requests referenceable: kind `request`, title = ask, text = why now and option labels. */
export const requestItemSource: ItemSource<RequestsTables> = {
  name: "requests",
  eventTypes: REQUEST_EVENTS,
  read,
};
