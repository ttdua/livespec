import type { Credential, CredentialStore } from "@earendil-works/pi-ai";
import { traced } from "@livespec/contracts/app";
import {
  domainError,
  err,
  ok,
  type Async,
  type DomainError,
  type Logger,
  type Result,
  type Span,
  type Tracer,
} from "@livespec/contracts";
import {
  decideEditProvider,
  decideRemoveProvider,
  splitOrchestratorModelId,
  type DiscoveredModel,
  type KeyState,
  type OrchestratorProvider,
  type ProviderView,
} from "../../domain/orchestrator-providers.ts";
import { invalidProvider } from "../../domain/issues.ts";
import { validateProvider } from "../../domain/validate-provider.ts";
import type { ProviderModelCatalog } from "../../adapters/ports.ts";
import type { BuiltinCatalog, PoolsRepository } from "../ports.ts";
import type { Serial } from "../serial.ts";
import type { PoolEvents } from "./pool-events.ts";

type InvalidProvider = DomainError<"invalid-provider">;
type NotFound = DomainError<"provider-not-found">;

export type OrchestratorProviders = {
  registerProvider(
    input: unknown,
  ): Async<OrchestratorProvider, "invalid-provider" | "provider-exists">;
  editProvider(
    input: unknown,
  ): Async<OrchestratorProvider, "invalid-provider" | "provider-not-found" | "provider-in-use">;
  removeProvider(id: string): Async<void, "provider-not-found" | "provider-in-use">;
  setProviderKey(id: string, key: string): Async<void, "provider-not-found" | "invalid-provider">;
  clearProviderKey(id: string): Async<void, "provider-not-found">;
  discoverProviderModels(
    id: string,
  ): Async<readonly DiscoveredModel[], "provider-not-found" | "no-credential" | "discovery-failed">;
  listProviders(): Promise<readonly ProviderView[]>;
  builtinProviderChoices(): readonly { id: string; name: string }[];
  findProvider(id: string): Promise<OrchestratorProvider | undefined>;
};

type Deps = {
  repo: PoolsRepository;
  builtin: BuiltinCatalog;
  credentials: CredentialStore;
  catalog: ProviderModelCatalog;
  tracer: Tracer;
  logger: Logger;
  serial: Serial;
  events: PoolEvents;
};

const notFound = (id: string): NotFound =>
  domainError("provider-not-found", `provider ${id} is not registered`);

const needsKey = (p: OrchestratorProvider): boolean => p.kind === "builtin" || p.auth === "api-key";

const storedKey = (c: Credential | undefined): string | undefined =>
  c?.type === "api_key" && c.key !== undefined && c.key.length > 0 ? c.key : undefined;

export function createOrchestratorProviders(deps: Deps): OrchestratorProviders {
  const { repo, builtin, credentials, catalog, tracer, logger, serial, events } = deps;
  const builtinIds = (): ReadonlySet<string> => new Set(builtin.providers().map((p) => p.id));
  const publishOnOk = async <T, E extends string>(
    result: Result<T, DomainError<E>>,
  ): Promise<Result<T, DomainError<E>>> => {
    if (result.ok) await events.changed({ scope: "orchestrator" });
    return result;
  };
  const command = <T, C extends string>(
    name: string,
    providerId: string | undefined,
    fn: (span: Span) => Promise<Result<T, DomainError<C>>>,
  ): Async<T, C> =>
    traced(
      tracer,
      `pools.${name}`,
      providerId === undefined ? {} : { "provider.id": providerId },
      fn,
    );

  const keyStateOf = async (p: OrchestratorProvider): Promise<KeyState> => {
    if (!needsKey(p)) return "not-needed";
    return storedKey(await credentials.read(p.id)) === undefined ? "not-set" : "set";
  };

  async function register(span: Span, input: unknown) {
    const valid = validateProvider(input, builtinIds());
    if (!valid.ok) return valid;
    span.setAttribute("provider.id", valid.value.id);
    const inserted = await serial(() => repo.insertProvider(valid.value));
    return inserted.ok ? ok(valid.value) : inserted;
  }

  async function edit(span: Span, input: unknown) {
    const valid = validateProvider(input, builtinIds());
    if (!valid.ok) return valid;
    const next = valid.value;
    span.setAttribute("provider.id", next.id);
    return serial(async () => {
      const current = await repo.findProvider(next.id);
      if (current === undefined) return err(notFound(next.id));
      if (current.kind !== next.kind) {
        return err<InvalidProvider>(
          invalidProvider([{ path: "kind", message: "cannot change after registration" }]),
        );
      }
      const decided = decideEditProvider(next, await repo.listOrchestrator());
      if (!decided.ok) return decided;
      await repo.saveProvider(next);
      return ok(next);
    });
  }

  async function remove(id: string) {
    const removed = await serial(async () => {
      if ((await repo.findProvider(id)) === undefined) return err(notFound(id));
      const decided = decideRemoveProvider(id, await repo.listOrchestrator());
      if (!decided.ok) return decided;
      await repo.removeProvider(id);
      return ok(undefined);
    });
    if (!removed.ok) return removed;
    try {
      await credentials.delete(id);
    } catch {
      logger.warn("orchestrator key delete failed", { providerId: id });
    }
    return removed;
  }

  async function setKey(id: string, key: string) {
    return serial(async () => {
      const provider = await repo.findProvider(id);
      if (provider === undefined) return err(notFound(id));
      const message = !needsKey(provider)
        ? "this provider takes no key"
        : key.length === 0
          ? "must not be empty"
          : undefined;
      if (message !== undefined) return err(invalidProvider([{ path: "key", message }]));
      await credentials.modify(id, async () => ({ type: "api_key", key }));
      return ok(undefined);
    });
  }

  async function clearKey(id: string) {
    return serial(async () => {
      if ((await repo.findProvider(id)) === undefined) return err(notFound(id));
      await credentials.delete(id);
      return ok(undefined);
    });
  }

  async function discover(
    id: string,
  ): Promise<
    Result<
      readonly DiscoveredModel[],
      DomainError<"provider-not-found" | "no-credential" | "discovery-failed">
    >
  > {
    const provider = await repo.findProvider(id);
    if (provider === undefined) return err(notFound(id));
    if (provider.kind === "builtin") return ok(builtin.models(id));
    const key = provider.auth === "api-key" ? storedKey(await credentials.read(id)) : undefined;
    if (provider.auth === "api-key" && key === undefined) {
      return err(domainError("no-credential", `no key stored for provider ${id}`));
    }
    return catalog.list(provider, key);
  }

  return {
    registerProvider: (input) =>
      command("register-provider", undefined, async (span) =>
        publishOnOk(await register(span, input)),
      ),
    editProvider: (input) =>
      command("edit-provider", undefined, async (span) => publishOnOk(await edit(span, input))),
    removeProvider: (id) =>
      command("remove-provider", id, async () => publishOnOk(await remove(id))),
    setProviderKey: (id, key) =>
      command("set-provider-key", id, async () => publishOnOk(await setKey(id, key))),
    clearProviderKey: (id) =>
      command("clear-provider-key", id, async () => publishOnOk(await clearKey(id))),
    discoverProviderModels: (id) => command("discover-provider-models", id, () => discover(id)),
    async listProviders() {
      const [providers, pool] = await Promise.all([repo.listProviders(), repo.listOrchestrator()]);
      return Promise.all(
        providers.map(async (p): Promise<ProviderView> => ({
          ...p,
          keyState: await keyStateOf(p),
          poolModels: pool.filter(
            (m) => splitOrchestratorModelId(m.ref.modelId)?.provider === p.id,
          ),
        })),
      );
    },
    builtinProviderChoices: () => builtin.providers(),
    findProvider: (id) => repo.findProvider(id),
  };
}
