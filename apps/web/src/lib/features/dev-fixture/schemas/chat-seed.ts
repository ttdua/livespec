import {
  array,
  boolean,
  integer,
  maxLength,
  maxValue,
  minLength,
  minValue,
  number,
  object,
  optional,
  picklist,
  pipe,
  record,
  regex,
  string,
} from "valibot";

const slug = pipe(string(), regex(/^[a-z0-9]+(-[a-z0-9]+)*$/), maxLength(60));
const line = pipe(string(), minLength(1), maxLength(500));
const id = pipe(string(), minLength(1), maxLength(64));
const decision = picklist(["reply", "command", "attach", "shape"]);
const itemState = picklist(["open", "closed", "merged"]);
const route = object({ decision, change: optional(slug) });

const itemNumber = pipe(number(), integer(), minValue(1), maxValue(100_000));

const choice = object({
  decision: picklist(["reply", "attach", "shape"]),
  /** Name of a seeded change, for `attach`. */
  change: optional(slug),
  /** Title of a seeded Shaping, for a `shape` into it. */
  shaping: optional(line),
  /** Title of the new Shaping a `shape` without `shaping` opens. */
  title: optional(line),
});

/** Makes the message the orchestrator's question about the message at the 1-based `about`. */
const question = object({
  about: pipe(number(), integer(), minValue(1)),
  choices: pipe(array(choice), minLength(2), maxLength(4)),
});

const message = object({
  author: picklist(["user", "orchestrator"]),
  /** May hold `{change:<name>}`, `{request:<ask>}` and `{requirement:<name>}`, which become chips. */
  text: pipe(string(), minLength(1), maxLength(2000)),
  widgets: optional(pipe(array(pipe(string(), maxLength(200))), maxLength(10))),
  /** `change:<name>` or `shaping:<title>` of a seeded one. */
  thread: optional(pipe(string(), maxLength(200))),
  routing: optional(route),
  redirects: optional(pipe(array(route), maxLength(10))),
  question: optional(question),
});

export const seedChatSchema = object({
  repo: optional(slug),
  /**
   * `unavailable` keeps the project's connection unset-like (`conn-1`): no connection at all.
   * `read-fails` connects the forge but every item listing and search answers `unavailable`.
   */
  forge: optional(picklist(["unavailable", "read-fails"])),
  changes: optional(
    pipe(
      array(
        object({
          name: slug,
          start: optional(boolean()),
          phase: optional(slug),
          /** Phase the change moves to after the messages are posted (a widget then shows it as newer). */
          advanceTo: optional(slug),
          abandon: optional(boolean()),
          merge: optional(boolean()),
          /** Merged after the messages, so a question asked about it can still name it. */
          mergeAfter: optional(boolean()),
        }),
      ),
      maxLength(20),
    ),
  ),
  requests: optional(pipe(array(object({ change: slug, ask: line, whyNow: line })), maxLength(20))),
  shapings: optional(pipe(array(object({ title: line })), maxLength(5))),
  forgeItems: optional(
    pipe(
      array(
        object({
          number: itemNumber,
          kind: picklist(["issue", "pull-request"]),
          title: line,
          state: itemState,
          /** The state of the stored copy: loaded in it, then the forge changes to `state`. */
          copy: optional(itemState),
        }),
      ),
      maxLength(100),
    ),
  ),
  messages: pipe(array(message), maxLength(200)),
});

export const chatPostSchema = object({
  projectId: id,
  author: picklist(["user", "orchestrator"]),
  text: pipe(string(), minLength(1), maxLength(2000)),
  /** Id of the Shaping whose thread takes the message. */
  thread: optional(id),
});

export const chatForgeItemSchema = object({
  projectId: id,
  number: itemNumber,
  state: itemState,
  load: boolean(),
});

export const chatRouteSchema = object({
  projectId: id,
  messageId: id,
  decision: picklist(["reply", "command", "shape"]),
});

export const chatAskSchema = object({ projectId: id, messageId: id });
export const chatAnswerRequestSchema = object({ projectId: id, requestId: id });
export const chatOpenRequestSchema = object({ projectId: id, change: slug });
export const shapingOpenRequestSchema = object({ projectId: id, shapingId: id, changeId: id });
export const chatRemoveProjectSchema = object({ projectId: id });
export const chatMergeChangeSchema = object({ projectId: id, changeId: id });

/** What `seedChat` returns: the project, and the ids by name (`message-<n>` for the messages). */
export const seededChatSchema = object({ projectId: string(), ids: record(string(), string()) });
