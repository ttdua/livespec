import {
  sqliteChangeRepositories,
  type PhaseExitCheck,
  type StatusSignalSource,
} from "@livespec/changes";
import type { EventBus, EventOf } from "@livespec/contracts";
import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import { sqliteRepositories as sqliteProjectRepositories } from "@livespec/projects";
import { sqliteRequestRepositories, type RequestRepository } from "@livespec/requests";
import { errorName } from "@livespec/session-pool";
import {
  createChangeQueue,
  createShippingService,
  createShippingWatcher,
  shippingEffectHandlers,
  sqliteShipmentRepositories,
  type ShippingDeps,
  type ShippingService,
  type ShippingWatcher,
} from "@livespec/shipping";
import { sqliteUnitRepositories } from "@livespec/units";
import { projectCredentialsOf, shipRepoOf } from "./ship-repo.ts";
import {
  shipChangesOf,
  shipDocsCheckOf,
  shipDocsOf,
  shipForgeOf,
  shipGatesOf,
} from "./shipping-adapters.ts";
import {
  ChangeIssuesToken,
  ChangesToken,
  ClockToken,
  DurableDocsToken,
  EventBusToken,
  ForgeConnectionsToken,
  GitToken,
  IdGeneratorToken,
  LoggerToken,
  ProjectForgeToken,
  RepoWorkspaceToken,
  ShippingToken,
  ShippingWatcherToken,
  SpecsExportToken,
  StoreToken,
  TokenSourceToken,
  TracerToken,
} from "./tokens.ts";
import type { EffectHandlerContribution } from "./wire-effects.ts";
import type { AppAdapters } from "./wire.ts";

/** The one deps object of the service, the watcher and the effect handlers, with their one queue. */
const ShippingDepsToken = token<ShippingDeps>("ShippingDeps");

/** `late` resolves the changes service, which reads the shipping signals, and what depends on it. */
function shippingDeps(r: Resolver, late: Resolver): ShippingDeps {
  const store = r.resolve(StoreToken);
  const changes = sqliteChangeRepositories(store);
  const units = sqliteUnitRepositories(store);
  const { projects } = sqliteProjectRepositories(store);
  const docs = r.resolve(DurableDocsToken);
  const credentials = projectCredentialsOf({
    connections: r.resolve(ForgeConnectionsToken),
    tokens: r.resolve(TokenSourceToken),
  });
  return {
    db: store,
    repos: sqliteShipmentRepositories,
    changes: shipChangesOf({ changes, projects, service: () => late.resolve(ChangesToken) }),
    gates: shipGatesOf(sqliteRequestRepositories(store)),
    docs: shipDocsOf(docs),
    repo: shipRepoOf({
      changes,
      projects,
      unitNames: async (id) => (await units.units(id)).map((unit) => unit.name),
      credentials,
      workspace: r.resolve(RepoWorkspaceToken),
      specsExport: r.resolve(SpecsExportToken),
      git: r.resolve(GitToken),
    }),
    forge: shipForgeOf({ forge: r.resolve(ProjectForgeToken), projects, credentials }),
    issueLinks: { linked: (projectId) => late.resolve(ChangeIssuesToken)(projectId) },
    queue: createChangeQueue(),
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    bus: r.resolve(EventBusToken),
    logger: r.resolve(LoggerToken),
    tracer: r.resolve(TracerToken),
  };
}

type GatePublisher = { start(): void; stop(): Promise<void> };

/** Publishes a change when its Ship gate is approved; `stop` waits for the running publishes. */
function gatePublisher(deps: {
  bus: EventBus;
  requests: Pick<RequestRepository, "get">;
  service: Pick<ShippingService, "publishApproved">;
  logger: ShippingDeps["logger"];
}): GatePublisher {
  const { bus, requests, service, logger } = deps;
  const running = new Set<Promise<void>>();
  let unsubscribe: (() => void) | undefined;

  async function publishAnswered(answered: EventOf<"request.answered">["payload"]): Promise<void> {
    if (answered.optionId !== "approve") return;
    const request = await requests.get(answered.requestId);
    if (request?.kind !== "ship-gate" || request.subject.kind !== "change") return;
    await service.publishApproved(request.subject.changeId);
  }

  function onAnswered({ payload }: EventOf<"request.answered">): void {
    const { requestId } = payload;
    const publish = publishAnswered(payload).catch((error: unknown) =>
      logger.error("publishing an answered gate failed", { requestId, error: errorName(error) }),
    );
    running.add(publish);
    void publish.then(() => running.delete(publish));
  }

  return {
    start() {
      unsubscribe ??= bus.subscribe("request.answered", onAnswered);
    },
    async stop() {
      unsubscribe?.();
      unsubscribe = undefined;
      await Promise.all(running);
    },
  };
}

function shippingWatcher(r: Resolver, a: Pick<AppAdapters, "scheduler">): ShippingWatcher {
  const service = r.resolve(ShippingToken);
  const logger = r.resolve(LoggerToken);
  const publisher = gatePublisher({
    bus: r.resolve(EventBusToken),
    requests: sqliteRequestRepositories(r.resolve(StoreToken)),
    service,
    logger,
  });
  const watcher = createShippingWatcher({
    service,
    logger,
    ...(a.scheduler === undefined ? {} : { scheduler: a.scheduler }),
  });
  return {
    start() {
      publisher.start();
      watcher.start();
    },
    async stop() {
      await Promise.all([publisher.stop(), watcher.stop()]);
    },
  };
}

/** Binds the shipping service and its watcher, which disposal stops. */
export function bindShipping(
  registry: Registry,
  a: Pick<AppAdapters, "scheduler">,
  late: Resolver,
): Registry {
  return registry
    .bind(
      ShippingDepsToken,
      singleton((r) => shippingDeps(r, late)),
    )
    .bind(
      ShippingToken,
      singleton((r) => createShippingService(r.resolve(ShippingDepsToken))),
    )
    .bind(
      ShippingWatcherToken,
      singleton((r) => shippingWatcher(r, a), { dispose: (watcher) => watcher.stop() }),
    );
}

/**
 * Publishes Ship gates as they are approved and starts the synchronisations, the first one at
 * once; an app-start step after the effects dispatcher.
 */
export function startShipping(r: Resolver): void {
  r.resolve(ShippingWatcherToken).start();
}

type ShippingHandlers = ReturnType<typeof shippingEffectHandlers>;

/**
 * The handlers of the work after a close; the shipping deps are resolved when an effect runs, so
 * the dispatcher (bound before the services) forms no resolution cycle.
 */
export const shippingEffectContribution: EffectHandlerContribution = {
  module: "shipping",
  handlers: (r) => {
    const handlers = () => shippingEffectHandlers(r.resolve(ShippingDepsToken));
    return {
      "shipping.close-issues": (effect) => handlers()["shipping.close-issues"](effect),
      "shipping.clean-up": (effect) => handlers()["shipping.clean-up"](effect),
      "shipping.release": (effect) => handlers()["shipping.release"](effect),
    } satisfies ShippingHandlers;
  },
};

/** The shipping status signals of the changes service, resolving shipping on first use. */
export function shippingSignals(late: Resolver): StatusSignalSource {
  return { signals: (projectId) => late.resolve(ShippingToken).signals(projectId) };
}

/** The durable docs check of the ship phase of the changes service. */
export function shippingExitCheck(r: Resolver): PhaseExitCheck {
  return shipDocsCheckOf(r.resolve(DurableDocsToken));
}
