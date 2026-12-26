import type { Clock, EventBus, IdGenerator, Logger, Timers, Tracer } from "@livespec/contracts";
import type { InputQueue, RoutingDeps, RoutingLog } from "@livespec/inputs";
import type { ProjectForge } from "@livespec/mcp";
import type { ChatStore } from "../ports.ts";
import type { MessageLock } from "./message-lock.ts";
import type {
  ChangeIssuesRead,
  ChangesPort,
  ConversationPort,
  IssueLabelStore,
  ProjectsPort,
  RequestsPort,
  ShapingsPort,
} from "./ports.ts";

export type OrchestratorDeps = Readonly<{
  chat: ChatStore;
  inputs: InputQueue;
  routing: RoutingLog;
  routingDeps: RoutingDeps;
  changes: ChangesPort;
  shapings: ShapingsPort;
  requests: RequestsPort;
  projects: ProjectsPort;
  forge: ProjectForge;
  changeIssues: ChangeIssuesRead;
  labels: IssueLabelStore;
  timers: Timers;
  conversation: ConversationPort;
  /** One lock for everything that routes: the service and the tools must share it. */
  messageLock: MessageLock;
  clock: Clock;
  ids: IdGenerator;
  bus: EventBus;
  logger: Logger;
  tracer: Tracer;
}>;
