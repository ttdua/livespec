import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import { REMOTE, callRemote, seed, ensureApp } from "./remote-bridge.ts";

/** Creates the docs-less project `acme/<repo>` (default `demo`); returns its id. */
export async function seedProject(screen: WebScreen, repo?: string): Promise<string> {
  await ensureApp(screen);
  const id = await (repo === undefined
    ? callRemote(screen, REMOTE, "seedProject")
    : callRemote(screen, REMOTE, "seedProject", { repo }));
  return v.parse(v.string(), id);
}

export async function seedProjects(screen: WebScreen, count: number): Promise<void> {
  await seed(screen, "seedProjects", { count });
}

export async function seedClone(screen: WebScreen, behaviour: string): Promise<void> {
  await seed(screen, "seedClone", { behaviour });
}

export async function releaseClone(screen: WebScreen): Promise<void> {
  await seed(screen, "releaseClone");
}

export async function seedOrchestratorModel(screen: WebScreen, modelId: string): Promise<void> {
  await seed(screen, "seedOrchestratorModel", { modelId });
}

export async function seedEnvironment(screen: WebScreen, gitVersion: string | null): Promise<void> {
  await seed(screen, "seedEnvironment", { gitVersion });
}
