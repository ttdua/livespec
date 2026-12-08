import { domainError, err, type Async } from "@livespec/contracts";
import type { SourceFetcher } from "../../ports.ts";
import type { FetchErrorCode, Snapshot, SourceSpec } from "../../domain/values.ts";
import { folderFetcher } from "./folder.ts";
import { gitFetcher, type GitFetcherOpts } from "./git.ts";

export function createSourceFetcher(opts: GitFetcherOpts = {}): SourceFetcher {
  const git = gitFetcher(opts);
  return {
    async fetch(spec: SourceSpec): Async<Snapshot, FetchErrorCode> {
      switch (spec.kind) {
        case "git":
          return git.fetch(spec);
        case "folder":
          return folderFetcher.fetch(spec);
        default:
          return err(domainError("invalid-source", "unknown source kind"));
      }
    },
  };
}
