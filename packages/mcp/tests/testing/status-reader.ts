import { domainError, err, ok } from "@livespec/contracts";
import type { DomainError, Result } from "@livespec/contracts";
import type { SessionBinding } from "../../src/domain/binding.ts";
import type { StatusReader, SubjectStatus } from "../../src/ports.ts";

export class InMemoryStatusReader implements StatusReader {
  readonly #entries = new Map<string, SubjectStatus | DomainError<string>>();

  set(subjectId: string, s: SubjectStatus | DomainError<string>): void {
    this.#entries.set(subjectId, s);
  }

  async read(binding: SessionBinding): Promise<Result<SubjectStatus, DomainError<string>>> {
    const found = this.#entries.get(binding.subject.id);
    if (found === undefined) return err(domainError("not-found", "subject not found"));
    return "code" in found ? err(found) : ok(found);
  }
}
