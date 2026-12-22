import { domainError, err, type Async, type DomainError, type Result } from "@livespec/contracts";
import type { SourceFetcher } from "../../src/ports.ts";
import type { FetchErrorCode, Snapshot, SourceSpec } from "../../src/domain/values.ts";

export class StaticSourceFetcher implements SourceFetcher {
  private readonly results = new Map<string, Result<Snapshot, DomainError<FetchErrorCode>>>();

  set(spec: SourceSpec, r: Result<Snapshot, DomainError<FetchErrorCode>>): void {
    this.results.set(JSON.stringify(spec), r);
  }

  async fetch(spec: SourceSpec): Async<Snapshot, FetchErrorCode> {
    return (
      this.results.get(JSON.stringify(spec)) ??
      err(domainError("not-found", "no source configured in the fake"))
    );
  }
}
