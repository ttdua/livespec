import type { Clock, EventBus, IdGenerator, Logger, Timers, Tracer } from "@livespec/contracts";
import type { InputQueue, RoutingDeps, RoutingLog } from "@livespec/inputs";
import type { ProjectForge } from "@livespec/mcp";
import type { ChatStore } from "../ports.ts";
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
  clock: Clock;
  ids: IdGenerator;
  bus: EventBus;
  logger: Logger;
  tracer: Tracer;
}>;
