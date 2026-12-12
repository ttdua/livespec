import {
  domainError,
  err,
  hasAsciiControl,
  idOf,
  ok,
  parseId,
  type DomainError,
  type Result,
  type UnitId,
} from "@livespec/contracts";
import { changePath, isName, isOwnerOrRepo, unitPath } from "../workspace/names.ts";
import type { VerifyRunRequest, VerifyTarget } from "./types.ts";

export const MAX_TIMEOUT_MS = 86_400_000;

export type ValidRequest = VerifyRunRequest & { readonly unitId?: UnitId };

const invalid = (message: string): Result<never, DomainError<"invalid-request">> =>
  err(domainError("invalid-request", message));

/** Whitespace, `:` or `..` in a base revision; control characters are checked by `hasAsciiControl`. */
const FORBIDDEN_REV = /[\s:]|\.\./u;

/** Directory a change or unit target runs in; a base target has no fixed directory. */
export function targetDirectory(target: VerifyTarget): string {
  return target.kind === "unit" ? unitPath(target.ref) : changePath(target.ref);
}

function checkTarget(target: VerifyTarget): string | undefined {
  if (!isOwnerOrRepo(target.ref.owner)) return "invalid owner";
  if (!isOwnerOrRepo(target.ref.repo)) return "invalid repository";
  if (!isName(target.ref.change)) return "invalid change name";
  if (target.kind === "unit" && !isName(target.ref.unit)) return "invalid unit name";
  if (target.kind !== "base") return undefined;
  if (target.unit !== undefined && !isName(target.unit)) return "invalid unit name";
  const rev = target.base;
  if (rev === "" || rev.startsWith("-") || hasAsciiControl(rev) || FORBIDDEN_REV.test(rev)) {
    return "invalid base revision";
  }
  return undefined;
}

function unitOf(target: VerifyTarget): UnitId | undefined {
  if (target.kind === "unit") return idOf("unit", target.ref.unit);
  return target.kind === "base" && target.unit !== undefined
    ? idOf("unit", target.unit)
    : undefined;
}

/** A request as it arrives at the boundary: ids are plain strings until validated. */
export type RawVerifyRequest = Omit<VerifyRunRequest, "projectId" | "changeId"> & {
  readonly projectId: string;
  readonly changeId: string;
};

export function validateRequest(
  raw: RawVerifyRequest,
): Result<ValidRequest, DomainError<"invalid-request">> {
  const projectId = parseId("project", raw.projectId);
  const changeId = parseId("change", raw.changeId);
  if (!projectId.ok || !changeId.ok) return invalid("project and change id required");
  if (raw.command.trim() === "") return invalid("command is empty");
  if (!Number.isInteger(raw.timeoutMs) || raw.timeoutMs < 1 || raw.timeoutMs > MAX_TIMEOUT_MS) {
    return invalid("timeout must be an integer from 1 to 86400000 ms");
  }
  const problem = checkTarget(raw.target);
  if (problem !== undefined) return invalid(problem);
  const unitId = unitOf(raw.target);
  const valid: ValidRequest = {
    ...raw,
    projectId: projectId.value,
    changeId: changeId.value,
    ...(unitId === undefined ? {} : { unitId }),
  };
  return ok(valid);
}
