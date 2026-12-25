import type { ProjectId } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import {
  ChangesToken,
  ConnectionsViewToken,
  DurableDocsToken,
  ForgeItemsToken,
  OrchestratorToken,
  ProjectsToken,
  RequestsToken,
  ModelPoolsToken,
  RoutingLogToken,
  ShapingsToken,
} from "#lib/server/composition/tokens.ts";
import type { ChatSeedPorts, ForgeItemChangePorts } from "./chat-seed.ts";
import { ensureFixtureModel } from "./fixture-model.ts";
import type { Handles } from "./handles.ts";

/** The GitHub user of the account every chat fixture shares. */
export const CHAT_ACCOUNT_USER = "chat-fixture";

async function ensureProject(
  scope: Resolver,
  repo: string,
  connection: string,
): Promise<ProjectId> {
  const projects = scope.resolve(ProjectsToken);
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: repo },
    integrationBranch: "main",
    connection,
    orchestratorModel: await ensureFixtureModel(scope.resolve(ModelPoolsToken)),
  });
  if (added.ok) return added.value.id;
  if (added.error.code !== "project-exists") throw new Error(added.error.message);
  const existing = (await projects.list()).find(
    (p) => p.repo.owner === "acme" && p.repo.name === repo,
  );
  if (existing === undefined) throw new Error("seeded project vanished");
  return existing.id;
}

/**
 * Adds the shared account without clearing other seeds, connects it (scope check included, as
 * `seedConnection` does) and creates `acme/<repo>` on its forge.
 */
async function connectAccount(
  scope: Resolver,
  handles: Pick<Handles, "forge">,
  repo: string,
): Promise<string> {
  const { forge } = handles;
  const ref = forge.addAccount(CHAT_ACCOUNT_USER);
  const view = scope.resolve(ConnectionsViewToken);
  if (!(await view.list()).connections.some((c) => c.ref === ref)) {
    const connected = await view.connect(ref);
    if (!connected.ok) throw new Error(`seedChat: ${connected.error.message}`);
  }
  forge.addRepositories(ref, [{ name: `acme/${repo}` }]);
  return ref;
}

/** Binds the chat seed ports to the services of an app scope. */
export function chatSeedPorts(
  scope: Resolver,
  handles: Pick<Handles, "forge" | "gates" | "signals">,
): ChatSeedPorts {
  return {
    projects: { ensure: (repo, connection) => ensureProject(scope, repo, connection) },
    forge: {
      connect: (repo) => connectAccount(scope, handles, repo),
      seedItem: (ref, repo, item) => handles.forge.seedItem(ref, `acme/${repo}`, item),
      setItemState: (ref, repo, number, state) =>
        handles.forge.setItemState(ref, `acme/${repo}`, number, state),
      failItemReads: (ref) => handles.forge.failItemReads(ref, true),
    },
    items: scope.resolve(ForgeItemsToken),
    steps: {
      changes: scope.resolve(ChangesToken),
      shapings: scope.resolve(ShapingsToken),
      gates: handles.gates,
      signals: handles.signals,
    },
    docs: scope.resolve(DurableDocsToken),
    requests: scope.resolve(RequestsToken),
    orchestrator: scope.resolve(OrchestratorToken),
    routing: scope.resolve(RoutingLogToken),
  };
}

/** Binds the forge item change ports to the services of an app scope. */
export function forgeItemChangePorts(
  scope: Resolver,
  handles: Pick<Handles, "forge" | "gates" | "signals">,
): ForgeItemChangePorts {
  const { forge, items } = chatSeedPorts(scope, handles);
  return {
    forge,
    items,
    projects: {
      find: async (projectId) => {
        const found = await scope.resolve(ProjectsToken).get(projectId);
        if (!found.ok) throw new Error(found.error.message);
        return { connection: found.value.settings.value.connection, repo: found.value.repo.name };
      },
    },
  };
}
