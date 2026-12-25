import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import { seed } from "./remote-bridge.ts";

/** What `seedChat` stores; mirrors the journeys' `ChatSeed`. */
export type ChatSeedArg = {
  repo?: string;
  forge?: "unavailable" | "read-fails";
  changes?: {
    name: string;
    start?: boolean;
    phase?: string;
    abandon?: boolean;
    merge?: boolean;
    mergeAfter?: boolean;
  }[];
  requests?: { change: string; ask: string; whyNow: string }[];
  shapings?: { title: string }[];
  forgeItems?: {
    number: number;
    kind: "issue" | "pull-request";
    title: string;
    state: "open" | "closed" | "merged";
    copy?: "open" | "closed" | "merged";
  }[];
  messages: {
    author: "user" | "orchestrator";
    text: string;
    widgets?: string[];
    thread?: string;
    routing?: { decision: "reply" | "command" | "attach" | "shape"; change?: string };
    redirects?: { decision: "reply" | "command" | "attach" | "shape"; change?: string }[];
    /** The orchestrator's question about the message at the 1-based `about`; `text` asks it. */
    question?: {
      about: number;
      choices: {
        decision: "reply" | "attach" | "shape";
        change?: string;
        shaping?: string;
        title?: string;
      }[];
    };
  }[];
};

const seededChatSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededChat = v.InferOutput<typeof seededChatSchema>;

export async function seedChat(screen: WebScreen, chat: ChatSeedArg): Promise<SeededChat> {
  return v.parse(seededChatSchema, await seed(screen, "seedChat", chat));
}

/** Changes a seeded item on the forge; with `load`, its stored copy follows. */
export async function chatForgeItem(
  screen: WebScreen,
  input: {
    projectId: string;
    number: number;
    state: "open" | "closed" | "merged";
    load: boolean;
  },
): Promise<void> {
  await seed(screen, "chatForgeItem", input);
}

/** Posts one more message, into the thread of the Shaping `thread` if given; returns its id. */
export async function chatPost(
  screen: WebScreen,
  input: { projectId: string; author: "user" | "orchestrator"; text: string; thread?: string },
): Promise<string> {
  return v.parse(v.string(), await seed(screen, "chatPost", input));
}

/** Asks a question about the message, with a `Just answer` and a new Shaping choice. */
export async function chatAsk(
  screen: WebScreen,
  input: { projectId: string; messageId: string },
): Promise<string> {
  return v.parse(v.string(), await seed(screen, "chatAsk", input));
}

export async function chatRoute(
  screen: WebScreen,
  input: { projectId: string; messageId: string; decision: "reply" | "command" | "shape" },
): Promise<void> {
  await seed(screen, "chatRoute", input);
}

export async function chatAnswerRequest(
  screen: WebScreen,
  input: { projectId: string; requestId: string },
): Promise<void> {
  await seed(screen, "chatAnswerRequest", input);
}

/** Opens a question about the named change; returns the request id. */
export async function chatOpenRequest(
  screen: WebScreen,
  input: { projectId: string; change: string },
): Promise<string> {
  return v.parse(v.string(), await seed(screen, "chatOpenRequest", input));
}

export async function chatRemoveProject(
  screen: WebScreen,
  input: { projectId: string },
): Promise<void> {
  await seed(screen, "chatRemoveProject", input);
}

export async function chatMergeChange(
  screen: WebScreen,
  input: { projectId: string; changeId: string },
): Promise<void> {
  await seed(screen, "chatMergeChange", input);
}

export type ChatCalls = {
  listMessages: number;
  resolveMany: number;
  forgeLists: number;
  forgeReads: number;
  related: number;
  versions: number;
};

/** Chat reads since the last reset; a delta of two reads proves how many a render made. */
export async function chatCalls(screen: WebScreen): Promise<ChatCalls> {
  return v.parse(
    v.object({
      listMessages: v.number(),
      resolveMany: v.number(),
      forgeLists: v.number(),
      forgeReads: v.number(),
      related: v.number(),
      versions: v.number(),
    }),
    await seed(screen, "chatCalls"),
  );
}
