import { domainError, err, type Async } from "@livespec/contracts";
import type { SourceFetcher } from "../../ports.ts";
import type { FetchErrorCode, Snapshot, SourceSpec } from "../../domain/values.ts";
import { createFolderFetcher } from "./folder.ts";
import { gitFetcher, type GitFetcherOpts } from "./git.ts";

/** `folderRoots`: when set, folder sources must be inside one of these folders. */
export type SourceFetcherOpts = GitFetcherOpts & { folderRoots?: readonly string[] };

export function createSourceFetcher(opts: SourceFetcherOpts = {}): SourceFetcher {
  const git = gitFetcher(opts);
  const folder = createFolderFetcher(opts.folderRoots);
  return {
    async fetch(spec: SourceSpec): Async<Snapshot, FetchErrorCode> {
      switch (spec.kind) {
        case "git":
          return git.fetch(spec);
        case "folder":
          return folder.fetch(spec);
        default:
          return err(domainError("invalid-source", "unknown source kind"));
      }
    },
  };
}
