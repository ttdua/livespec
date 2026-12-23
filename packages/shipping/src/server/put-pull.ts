import type { Async, ForgeErrorCode, PullRequest } from "@livespec/contracts";
import { changeBranch } from "../domain/branch.ts";
import type { PullText } from "../domain/pull-text.ts";
import type { ShippedPull } from "../domain/shipment.ts";
import { findPull } from "./find-pull.ts";
import type { ForgeTarget } from "./ports.ts";

/**
 * Gives the pushed branch of a change its pull request: updates the text of `current` while it is
 * open, else creates one, or takes the one the forge already has for the branch and gives it the
 * text. The answer of an update is not open when the pull request was closed or merged meanwhile.
 */
export async function putPull(
  target: ForgeTarget,
  changeName: string,
  text: PullText,
  current: ShippedPull | undefined,
): Async<PullRequest, ForgeErrorCode> {
  const { forge, repo, base } = target;
  const { title, body } = text;
  if (current?.state === "open") {
    return forge.updatePullRequest(repo, current.number, { title, body });
  }
  const head = changeBranch(changeName);
  const created = await forge.createPullRequest(repo, { title, body, head, base });
  if (created.ok || created.error.code !== "conflict") return created;
  const found = await findPull(target, head, title);
  if (!found.ok) return found;
  return found.value === undefined
    ? created
    : forge.updatePullRequest(repo, found.value.number, { title, body });
}
