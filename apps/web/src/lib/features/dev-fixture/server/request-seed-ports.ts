import type { ChangesService } from "@livespec/changes";
import type { IdGenerator } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { DurableDocs } from "@livespec/durable-docs";
import type { RequestsService } from "@livespec/requests";
import type { UserAnswers } from "@livespec/requests/user";
import type { ShapingsService } from "@livespec/shapings";
import {
  ChangesToken,
  DurableDocsToken,
  EffectDispatcherToken,
  IdGeneratorToken,
  RequestsToken,
  ShapingsToken,
  UserAnswersToken,
} from "#lib/server/composition/tokens.ts";
import type { ChatSeedPorts } from "./chat-seed.ts";
import { chatSeedPorts } from "./chat-seed-ports.ts";
import type { Handles } from "./handles.ts";
import type { SpecsSeedDeps } from "./specs-seed.ts";

/** What the request seeds and drives run over. */
export type RequestSeedPorts = Pick<
  ChatSeedPorts,
  "projects" | "forge" | "items" | "steps" | "docs" | "orchestrator"
> & {
  requests: Pick<RequestsService, "open" | "get" | "reply" | "revise" | "withdraw">;
  answers: UserAnswers;
  specs: SpecsSeedDeps;
  changes: Pick<ChangesService, "listChanges" | "writeDocument" | "document">;
  drafts: Pick<DurableDocs, "draft" | "discard">;
  shapings: Pick<ShapingsService, "get">;
  ids: IdGenerator;
  /** Runs the effects that are due, so what an answer or a message left to them is done. */
  runEffects(): Promise<void>;
};

/** Binds the request seed ports to the services of an app scope. */
export function requestSeedPorts(
  scope: Resolver,
  handles: Pick<Handles, "forge" | "gates" | "signals">,
): RequestSeedPorts {
  const { projects, forge, items, steps, docs, orchestrator } = chatSeedPorts(scope, handles);
  return {
    projects,
    forge,
    items,
    steps,
    docs,
    orchestrator,
    requests: scope.resolve(RequestsToken),
    answers: scope.resolve(UserAnswersToken),
    specs: { changes: scope.resolve(ChangesToken), docs: scope.resolve(DurableDocsToken) },
    changes: scope.resolve(ChangesToken),
    drafts: scope.resolve(DurableDocsToken),
    shapings: scope.resolve(ShapingsToken),
    ids: scope.resolve(IdGeneratorToken),
    runEffects: () => scope.resolve(EffectDispatcherToken).wake(),
  };
}
