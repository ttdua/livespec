import type { ForgeErrorCode } from "@livespec/contracts";
import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import { seed } from "./remote-bridge.ts";

export type FixtureCounters = {
  ghCalls: number;
  scopeChecks: number;
  tokenReads: number;
  projectLists: number;
  forgeLists: number;
};

export async function seedAccounts(
  screen: WebScreen,
  accounts: { github: string[]; gitea: string[]; ghFails?: ForgeErrorCode },
): Promise<void> {
  await seed(screen, "seedAccounts", accounts);
}

export async function seedConnection(
  screen: WebScreen,
  connection: { ref: string; scopes: string[]; checkFails?: ForgeErrorCode },
): Promise<void> {
  await seed(screen, "seedConnection", connection);
}

export async function seedRepositories(
  screen: WebScreen,
  input: { connection: string; repos: { name: string; push?: boolean; issues?: boolean }[] },
): Promise<void> {
  await seed(screen, "seedRepositories", input);
}

export async function fixtureCounters(screen: WebScreen): Promise<FixtureCounters> {
  return v.parse(
    v.object({
      ghCalls: v.number(),
      scopeChecks: v.number(),
      tokenReads: v.number(),
      projectLists: v.number(),
      forgeLists: v.number(),
    }),
    await seed(screen, "fixtureCounters"),
  );
}
