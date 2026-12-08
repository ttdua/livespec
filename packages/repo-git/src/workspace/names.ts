import { err, ok, type DomainError, type Result } from "@livespec/contracts";
import { join } from "node:path";
import { invalidName } from "./errors.ts";
import type { ChangeRef, RepoRef, UnitRef } from "./refs.ts";

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const OWNER_OR_REPO = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MAX_NAME = 41;
const BRANCH_PREFIX = "livespec/";
const VERIFY_ID = /^[a-z0-9][a-z0-9-]*$/;
const VERIFY_BRANCH_PREFIX = "livespec-verify/";

export const isName = (name: string): boolean => name.length <= MAX_NAME && NAME.test(name);

export const isOwnerOrRepo = (name: string): boolean =>
  OWNER_OR_REPO.test(name) && !name.endsWith(".git");

/** Refuses user info and schemes outside `schemes`; messages never echo the URL. */
export function checkUrl(
  url: string,
  schemes: readonly string[],
): Result<void, DomainError<"invalid-name">> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return err(invalidName("clone url is not a valid URL"));
  }
  if (!schemes.includes(parsed.protocol)) {
    return err(invalidName(`clone url scheme ${parsed.protocol} is not allowed`));
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return err(invalidName("clone url must not carry credentials"));
  }
  return ok(undefined);
}

function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/+$/, "").replace(/\.git$/, "");
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${path}`;
  } catch {
    return url.replace(/\/+$/, "").replace(/\.git$/, "");
  }
}

export const sameRepository = (a: string, b: string): boolean =>
  normalizeUrl(a) === normalizeUrl(b);

/** `livespec/<change>` or `livespec/<change>--<unit>` with valid parts. */
export function isPushBranch(branch: string): boolean {
  if (!branch.startsWith(BRANCH_PREFIX)) return false;
  const parts = branch.slice(BRANCH_PREFIX.length).split("--");
  return parts.length <= 2 && parts.every(isName);
}

export const changeBranch = (change: string): string => `${BRANCH_PREFIX}${change}`;
export const unitBranch = (change: string, unit: string): string =>
  `${BRANCH_PREFIX}${change}--${unit}`;

export const clonePath = (ref: RepoRef): string => join(ref.root, ref.owner, ref.repo);
export const changePath = (ref: ChangeRef): string => `${clonePath(ref)}/.worktrees/${ref.change}`;
export const unitPath = (ref: UnitRef): string =>
  `${clonePath(ref)}/.worktrees/${ref.change}--${ref.unit}`;

export const isVerifyId = (id: string): boolean => VERIFY_ID.test(id);
export const verifyBaseBranch = (id: string): string => `${VERIFY_BRANCH_PREFIX}${id}`;
export const verifyBasePath = (ref: RepoRef, id: string): string =>
  `${clonePath(ref)}/.worktrees/.verify-${id}`;
