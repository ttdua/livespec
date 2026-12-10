import { err, ok, type Result } from "@livespec/contracts";
import { invalidManifest, type InvalidManifest, type ManifestIssue } from "./manifest.ts";

export class IssueCollector {
  readonly issues: ManifestIssue[] = [];

  at(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  /** Returns `value` when nothing was reported, otherwise the collected issues. */
  finish<T>(value: T): Result<T, InvalidManifest> {
    return this.issues.length === 0 ? ok(value) : err(invalidManifest(this.issues));
  }
}
