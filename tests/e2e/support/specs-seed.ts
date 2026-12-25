import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import { REMOTE, callRemote, failureOf, ensureApp } from "./remote-bridge.ts";

const SPECS_REMOTE = "/src/lib/features/specs/remote/specs.remote.ts";

type SpecDeltaOp = "change-requirement" | "add-term";

/**
 * Seeds the Specs fixture on project `acme/<repo>` (default `demo`), with further `requirements`
 * of the given names and texts; returns the project id.
 */
export async function seedSpecs(
  screen: WebScreen,
  repo?: string,
  requirements: readonly { name: string; text: string }[] = [],
): Promise<string> {
  await ensureApp(screen);
  const id = await (repo === undefined
    ? callRemote(screen, REMOTE, "seedSpecs")
    : callRemote(screen, REMOTE, "seedSpecs", { repo, requirements }));
  return v.parse(v.string(), id);
}

export async function addCapabilities(
  screen: WebScreen,
  projectId: string,
  count: number,
  requirements: number,
): Promise<string[]> {
  const ids = await callRemote(screen, REMOTE, "addCapabilities", {
    projectId,
    count,
    requirements,
  });
  return v.parse(v.array(v.string()), ids);
}

export async function writeSpecDelta(
  screen: WebScreen,
  projectId: string,
  change: string,
  op: SpecDeltaOp,
  target: string,
  apply: boolean,
): Promise<void> {
  await callRemote(screen, REMOTE, "writeSpecDelta", { projectId, change, op, target, apply });
}

/** Calls the `getSpecs` query from the page; resolves to the rejection's status and message, if any. */
export async function getSpecsFailure(
  screen: WebScreen,
  projectId: string,
): Promise<{ status: unknown; message: unknown } | null> {
  return failureOf(screen, SPECS_REMOTE, "getSpecs", projectId);
}
