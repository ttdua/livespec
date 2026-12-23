import { createHash } from "node:crypto";
import {
  cutText,
  domainError,
  err,
  ok,
  type Async,
  type CapabilityTag,
  type ForgeErrorCode,
  type ForgePort,
  type ProjectId,
  type RepoRef,
  type Timers,
} from "@livespec/contracts";
import { SOURCE_CONTENT_MAX, type ShapingSource } from "@livespec/shapings";
import { forgeItemsOf, type ForgeItem } from "../domain/forge-items.ts";
import type { ChatMessage } from "../domain/message.ts";
import type { OrchestratorDeps } from "./deps.ts";
import type { ServiceErrorCode } from "./ports.ts";

const ITEMS_MAX = 20;
const VERSION_LENGTH = 16;
/** One limit for all reads of a message: a thread reply is routed inside the request that posts it. */
// shortcut: stops waiting but does not abort the forge calls; pass a signal once ForgePort takes one (issue: pending)
const FORGE_READ_TIMEOUT_MS = 10_000;

const FORGE_CODES: Readonly<Record<ForgeErrorCode, true>> = {
  "not-found": true,
  unauthorized: true,
  conflict: true,
  invalid: true,
  "rate-limited": true,
  unavailable: true,
};

const isForgeCode = (code: string): code is ForgeErrorCode => Object.hasOwn(FORGE_CODES, code);

type Options = Readonly<{
  tags?: readonly CapabilityTag[] | undefined;
  /** The issues the request asks to handle; absent when nobody named any. */
  issues?: readonly number[] | undefined;
}>;
type Forge = Readonly<{ forge: ForgePort; repo: RepoRef }>;

/** Only the code leaves: a forge error text may quote the item. */
const forgeFailure = (code: string, what: string) => {
  const known: ForgeErrorCode = isForgeCode(code) ? code : "unavailable";
  return err(domainError(known, `forge read of ${what} failed`));
};

/** Changes exactly when the title or the body does. */
const versionOf = (title: string, body: string): string =>
  createHash("sha256")
    .update(JSON.stringify([title, body]))
    .digest("hex")
    .slice(0, VERSION_LENGTH);

/** A source approval writes nothing to: its content is the title and, when there is one, the body. */
const referenceSource = (ref: string, title: string, body: string): ShapingSource => ({
  kind: "reference",
  ref,
  version: versionOf(title, body),
  content: cutText(body === "" ? title : `${title}\n\n${body}`, SOURCE_CONTENT_MAX),
});

async function issueSource(
  { forge, repo }: Forge,
  number: number,
  named: readonly number[] | undefined,
): Async<ShapingSource, ForgeErrorCode> {
  const read = await forge.getIssue(repo, number);
  if (!read.ok) return forgeFailure(read.error.code, `issue #${number}`);
  const { title, body } = read.value;
  if (named !== undefined && !named.includes(number)) {
    return ok(referenceSource(`issue/${number}`, title, body));
  }
  return ok({
    kind: "issue",
    number,
    version: versionOf(title, body),
    title,
    ...(body === "" ? {} : { content: cutText(body, SOURCE_CONTENT_MAX) }),
  });
}

/** A pull request is a `reference`: approval treats every `issue` source as an issue. */
async function pullRequestSource(
  { forge, repo }: Forge,
  number: number,
): Async<ShapingSource, ForgeErrorCode> {
  const read = await forge.getPullRequest(repo, number);
  if (!read.ok) return forgeFailure(read.error.code, `pull request #${number}`);
  const { title, body } = read.value;
  return ok(referenceSource(`pull-request/${number}`, title, body));
}

async function readItems(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  items: readonly ForgeItem[],
  named: readonly number[] | undefined,
): Async<readonly ShapingSource[], ForgeErrorCode> {
  const resolved = await deps.forge.forProject(projectId);
  if (!resolved.ok) return forgeFailure(resolved.error.code, "the project's items");
  const reads = await Promise.all(
    items.map((item) =>
      item.kind === "issue"
        ? issueSource(resolved.value, item.number, named)
        : pullRequestSource(resolved.value, item.number),
    ),
  );
  const sources: ShapingSource[] = [];
  for (const read of reads) {
    if (!read.ok) return read;
    sources.push(read.value);
  }
  return ok(sources);
}

/** `reads`, or `unavailable` once they take longer than the limit. */
async function withinLimit<T>(
  timers: Timers,
  reads: Async<T, ForgeErrorCode>,
): Async<T, ForgeErrorCode> {
  const expired = Promise.withResolvers<Awaited<Async<T, ForgeErrorCode>>>();
  const timer = timers.setTimeout(
    () => expired.resolve(forgeFailure("unavailable", "the message's items")),
    FORGE_READ_TIMEOUT_MS,
  );
  try {
    return await Promise.race([reads, expired.promise]);
  } finally {
    timers.clearTimeout(timer);
  }
}

/**
 * The sources a message gives a Shaping: the message, then one per distinct issue or pull request
 * chip, in order. Every chip is read before any source is returned.
 */
export async function shapeSources(
  deps: OrchestratorDeps,
  message: ChatMessage,
  opts: Options = {},
): Async<readonly [ShapingSource, ...ShapingSource[]], ServiceErrorCode> {
  const own: ShapingSource = {
    kind: "message",
    messageId: message.id,
    version: "1",
    content: cutText(message.text, SOURCE_CONTENT_MAX),
  };
  const items = forgeItemsOf(message.references);
  if (items.length > ITEMS_MAX) {
    return err(
      domainError("invalid-routing", `at most ${ITEMS_MAX} issues and pull requests per message`),
    );
  }
  const read =
    items.length === 0
      ? ok([])
      : await withinLimit(deps.timers, readItems(deps, message.projectId, items, opts.issues));
  if (!read.ok) return read;
  const tag = (source: ShapingSource): ShapingSource =>
    opts.tags === undefined ? source : { ...source, tags: opts.tags };
  return ok([tag(own), ...read.value.map(tag)]);
}
