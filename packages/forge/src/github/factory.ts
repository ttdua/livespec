import {
  domainError,
  err,
  ok,
  type DomainError,
  type ForgeErrorCode,
  type ForgePort,
  type Result,
} from "@livespec/contracts";
import type { Connection } from "../domain/account.ts";
import { markerLine } from "../domain/marker.ts";
import { createGithubForge } from "./forge.ts";
import type { GithubForgeOptions } from "./http.ts";

export interface GithubForgeFactory {
  forConnection(c: Connection): Result<ForgePort, DomainError<ForgeErrorCode>>;
}

/** Stateless: builds a new forge on each call. A non-GitHub connection is `invalid`. */
export function createGithubForgeFactory(
  deps: Omit<GithubForgeOptions, "connection" | "marker">,
): GithubForgeFactory {
  return {
    forConnection(c) {
      if (c.forge !== "github") {
        return err(domainError("invalid", `${c.ref} is not a GitHub connection`));
      }
      return ok(createGithubForge({ ...deps, connection: c, marker: markerLine(c) }));
    },
  };
}
