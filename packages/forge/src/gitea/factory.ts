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
import { createGiteaForge } from "./forge.ts";
import type { GiteaForgeOptions } from "./http.ts";

export interface GiteaForgeFactory {
  forConnection(c: Connection): Result<ForgePort, DomainError<ForgeErrorCode>>;
}

/** Stateless: builds a new forge on each call. A non-Gitea connection or one without base URL is `invalid`. */
export function createGiteaForgeFactory(
  deps: Omit<GiteaForgeOptions, "connection" | "marker">,
): GiteaForgeFactory {
  return {
    forConnection(c) {
      if (c.forge !== "gitea") {
        return err(domainError("invalid", `${c.ref} is not a Gitea connection`));
      }
      if (c.baseUrl === undefined) {
        return err(domainError("invalid", `${c.ref} has no base URL`));
      }
      return ok(createGiteaForge({ ...deps, connection: c, marker: markerLine(c) }));
    },
  };
}
