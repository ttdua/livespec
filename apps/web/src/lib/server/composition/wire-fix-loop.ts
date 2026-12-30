import { sqliteChangeRepositories } from "@livespec/changes";
import { systemTimers } from "@livespec/contracts/system";
import { singleton, token, type Registry, type Resolver, type Token } from "@livespec/di";
import {
  CLOSE_REVIEW_EFFECT,
  createFixLoopService,
  fixLoopEffectHandlers,
  MESSAGE_EFFECT,
  type FixLoopServiceDeps,
} from "@livespec/fix-loop";
import { sqliteRepository as sqlitePacksRepository } from "@livespec/packs";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { bunSkillCodec, createMaterialiser } from "@livespec/skills/server";
import { changeRefsOf } from "./change-refs.ts";
import { loopGitOf } from "./loop-git.ts";
import { loopPackOf } from "./loop-pack.ts";
import { loopReviewsOf } from "./loop-reviews.ts";
import { loopSessionsOf } from "./loop-sessions.ts";
import { loopChangesOf, loopUnitsOf } from "./loop-units.ts";
import type { MainSessionReader } from "./main-sessions-reader.ts";
import {
  ClockToken,
  DurableDocsToken,
  EffectDispatcherToken,
  EventBusToken,
  FixLoopToken,
  GitToken,
  IdGeneratorToken,
  LoggerToken,
  MainSessionsToken,
  ModelPoolsToken,
  ProjectsToken,
  RepoWorkspaceToken,
  ReviewsToken,
  SessionPoolToken,
  StoreToken,
  TracerToken,
  UnitsToken,
} from "./tokens.ts";
import type { EffectHandlerContribution } from "./wire-effects.ts";
import type { AppAdapters } from "./wire.ts";

/** Resolves `t` at the first call and keeps it, so that it can be used while the scope is disposed. */
function atFirstCall<T extends object>(r: Resolver, t: Token<T>): () => T {
  let kept: T | undefined;
  return () => (kept ??= r.resolve(t));
}

/** The services the steps use, each resolved at the call, so no resolution cycle forms. */
const servicesOf = (r: Resolver) => ({
  units: atFirstCall(r, UnitsToken),
  reviews: atFirstCall(r, ReviewsToken),
  projects: atFirstCall(r, ProjectsToken),
  docs: atFirstCall(r, DurableDocsToken),
  workspace: atFirstCall(r, RepoWorkspaceToken),
  models: atFirstCall(r, ModelPoolsToken),
  pool: atFirstCall(r, SessionPoolToken),
  mains: atFirstCall(r, MainSessionsToken),
});

/** Aborted when the fix loop is disposed. */
const LoopStopToken = token<AbortController>("FixLoopStop");

const LoopServicesToken = token<ReturnType<typeof servicesOf>>("FixLoopServices");
const FixLoopDepsToken = token<FixLoopServiceDeps>("FixLoopDeps");

function fixLoopDeps(r: Resolver, a: Pick<AppAdapters, "skills">): FixLoopServiceDeps {
  const { units, reviews, projects, docs, workspace, models, pool, mains } =
    r.resolve(LoopServicesToken);
  const store = r.resolve(StoreToken);
  const git = r.resolve(GitToken);
  const changes = sqliteChangeRepositories(store);
  const holders: MainSessionReader = { current: (id) => mains().current(id) };
  const refs = changeRefsOf(changes, { get: (id) => projects().get(id) });
  return {
    db: store,
    changes: loopChangesOf(changes, holders),
    units: loopUnitsOf({ refs, units, docs, workspace, git }),
    reviews: loopReviewsOf(reviews),
    sessions: loopSessionsOf({
      repo: sqliteSessionRepository(store),
      changes,
      mains: holders,
      models,
      pool,
      signal: r.resolve(LoopStopToken).signal,
    }),
    git: loopGitOf({ refs, projects, git }),
    pack: loopPackOf({
      changes,
      packs: sqlitePacksRepository(store),
      materialiser: createMaterialiser(a.skills.root),
      codec: bunSkillCodec,
    }),
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    bus: r.resolve(EventBusToken),
    logger: r.resolve(LoggerToken),
    tracer: r.resolve(TracerToken),
    timers: systemTimers,
    turnEnds: (f) => pool().onTurnEnded(f),
    launchBlocks: (f) => pool().onLaunchBlocked(f),
  };
}

/** Creates what the running steps use: an instance created before the service is disposed after it. */
function createWhatOutlivesTheLoop(r: Resolver): void {
  r.resolve(EffectDispatcherToken);
  for (const create of Object.values(r.resolve(LoopServicesToken))) create();
}

/**
 * Binds the fix loop service. Building it subscribes it to the events and session signals that
 * move its builds. Disposing it cancels a running start or finish and waits for the running
 * steps, before the session pool, the effects dispatcher, the Verify runner and the store go.
 */
export function bindFixLoop(registry: Registry, a: Pick<AppAdapters, "skills">): Registry {
  const stops = new WeakMap<object, () => void>();
  return registry
    .bind(
      LoopStopToken,
      singleton(() => new AbortController()),
    )
    .bind(
      LoopServicesToken,
      singleton((r) => servicesOf(r)),
    )
    .bind(
      FixLoopDepsToken,
      singleton((r) => fixLoopDeps(r, a)),
    )
    .bind(
      FixLoopToken,
      singleton(
        (r) => {
          createWhatOutlivesTheLoop(r);
          const service = createFixLoopService(r.resolve(FixLoopDepsToken));
          const detach = service.attach();
          const stop = r.resolve(LoopStopToken);
          stops.set(service, () => {
            detach();
            stop.abort();
          });
          return service;
        },
        {
          dispose: async (service) => {
            const disposed = service.dispose();
            stops.get(service)?.();
            await disposed;
          },
        },
      ),
    );
}

/** The fix loop's effect handlers; the deps resolve when an effect runs, so the dispatcher forms no cycle. */
export const fixLoopEffectContribution: EffectHandlerContribution = {
  module: "fix-loop",
  handlers: (r) => {
    const handlers = () => fixLoopEffectHandlers(r.resolve(FixLoopDepsToken));
    return {
      [MESSAGE_EFFECT]: (effect) => handlers()[MESSAGE_EFFECT](effect),
      [CLOSE_REVIEW_EFFECT]: (effect) => handlers()[CLOSE_REVIEW_EFFECT](effect),
    };
  },
};

/**
 * Builds the fix loop service, which subscribes to its events; an app-start step before the
 * effects dispatcher starts and before the MCP origin is set, which lets the pool recover.
 */
export function bindFixLoopEvents(r: Resolver): void {
  r.resolve(FixLoopToken);
}

/**
 * Continues the stored builds and review dispatches; an app-start step. Not awaited: the steps
 * wait for the pool's recovery, which waits for the MCP origin. `resume` never rejects.
 */
export function startFixLoop(r: Resolver): void {
  void r.resolve(FixLoopToken).resume();
}
