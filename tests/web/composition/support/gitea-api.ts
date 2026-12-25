import { noopLogger, noopTracer, type InMemoryForge } from "@livespec/contracts/fakes";
import {
  ok,
  type Clock,
  type DomainError,
  type ForgeErrorCode,
  type ForgeItemSummary,
  type ForgePort,
  type RepoRef,
  type Result,
} from "@livespec/contracts";
import { createGiteaForge, createKnownTokens, type Connection } from "@livespec/forge";
import * as v from "valibot";

const HOST = "git.example";
const STATUS_OF: Readonly<Record<ForgeErrorCode, number>> = {
  "not-found": 404,
  unauthorized: 401,
  conflict: 409,
  invalid: 422,
  "rate-limited": 429,
  unavailable: 503,
};

const NewPullBody = v.object({
  title: v.string(),
  body: v.string(),
  head: v.string(),
  base: v.string(),
});
const PatchBody = v.object({
  title: v.optional(v.string()),
  body: v.optional(v.string()),
  state: v.optional(v.literal("closed")),
});
const MergeBody = v.object({
  head_commit_id: v.string(),
  merge_title_field: v.string(),
  merge_message_field: v.string(),
});

type Answer = Readonly<{ status: number; body?: unknown }>;
type Failed = Readonly<{ ok: false; error: DomainError<ForgeErrorCode> }>;
const answered = (body?: unknown): Answer => ({ status: 200, body });
const refused = ({ error }: Failed): Answer => ({
  status: STATUS_OF[error.code],
  body: { message: error.message },
});
const answerOf = <T>(r: Result<T, DomainError<ForgeErrorCode>>, body: (value: T) => unknown) =>
  r.ok ? answered(body(r.value)) : refused(r);

const itemJson = (item: ForgeItemSummary) => ({
  number: item.number,
  title: item.title,
  body: "",
  state: item.state === "open" ? "open" : "closed",
  labels: [],
  html_url: item.url,
  pull_request: item.kind === "issue" ? null : { merged: item.state === "merged" },
});

/** The part of the forge's git repository that Gitea reads for a pull request. */
export type BranchHeads = { branchHead(branch: string): Promise<string | undefined> };

/**
 * The REST API of Gitea 1.27.3 over an in-memory forge, for pull requests, as recorded in
 * `packages/forge/tests/fixtures/gitea/contract.json`: `head.sha` is the current head of the
 * branch, also after the merge, and `head.ref` is the pull ref once the branch is deleted.
 */
export class GiteaApi {
  /** Runs once, after the next answer to `METHOD path`, before the caller sees it. */
  readonly #after = new Map<string, () => Promise<void>>();
  /** Pull refs that a push moved during the merge. */
  readonly #pullRefs = new Map<number, string>();
  /** Calls this API has no answer for; the adapter reports each only as a broken forge. */
  readonly #unknown: string[] = [];
  /** Gitea identifies a label by a number; the adapter reads it with the name. */
  readonly #labelIds = new Map<string, number>();

  constructor(
    private readonly forge: InMemoryForge,
    private readonly repo: RepoRef,
    private readonly git: BranchHeads,
  ) {}

  /** Names `sha` as the head of `number`, as Gitea does for a push that arrived while it merged. */
  movePullRef(number: number, sha: string): void {
    this.#pullRefs.set(number, sha);
  }

  after(call: string, work: () => Promise<void>): void {
    this.#after.set(call, work);
  }

  /** @throws when a call had no answer here, so that the test fails and names it. */
  expectOnlyKnownCalls(): void {
    if (this.#unknown.length === 0) return;
    throw new Error(`the Gitea API of this test does not know ${this.#unknown.join(", ")}`);
  }

  /** The Gitea adapter of the application on this API. */
  adapter(clock: Clock): ForgePort {
    const connection: Connection = {
      ref: `gitea:${HOST}:octo`,
      forge: "gitea",
      host: HOST,
      baseUrl: `https://${HOST}`,
      user: "octo",
      connectedAt: new Date(0),
    };
    const token = async () => ok("tok-gitea");
    return createGiteaForge({
      connection,
      marker: "<!-- m -->",
      tokens: { token, fresh: token, clear() {} },
      knownTokens: createKnownTokens(),
      clock,
      logger: noopLogger,
      tracer: noopTracer,
      fetch: (input, init) => this.#fetch(new Request(input, init)),
    });
  }

  async #fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(`/api/v1/repos/${this.repo.owner}/${this.repo.name}`, "");
    const call = `${request.method} ${path}`;
    const text = await request.text();
    const sent: unknown = text === "" ? undefined : JSON.parse(text);
    const { status, body } = await this.#answer(call, url.searchParams, sent);
    const after = this.#after.get(call);
    this.#after.delete(call);
    await after?.();
    return new Response(status === 204 ? null : JSON.stringify(body ?? ""), { status });
  }

  async #answer(call: string, query: URLSearchParams, sent: unknown): Promise<Answer> {
    const { forge, repo } = this;
    const number = Number(/\/(?:pulls|pull|issues)\/(\d+)/.exec(call)?.[1]);
    switch (call.replace(/\d+/, "N").replace(/\/(commits|branches)\/.+?(\/status)?$/, "/$1$2")) {
      case "POST /pulls": {
        const created = await forge.createPullRequest(repo, v.parse(NewPullBody, sent));
        return created.ok ? this.#pull(created.value.number) : refused(created);
      }
      case "GET /pulls/N":
        return this.#pull(number);
      case "PATCH /pulls/N": {
        const { state, title, body } = v.parse(PatchBody, sent);
        await this.#moveHead(number);
        const patch = {
          ...(title === undefined ? {} : { title }),
          ...(body === undefined ? {} : { body }),
        };
        const done =
          state === "closed"
            ? await forge.closePullRequest(repo, number)
            : await forge.updatePullRequest(repo, number, patch);
        return done.ok ? this.#pull(number) : refused(done);
      }
      case "POST /pulls/N/merge": {
        const merge = v.parse(MergeBody, sent);
        await this.#moveHead(number);
        const merged = await forge.squashMerge(repo, number, {
          expectedHeadSha: merge.head_commit_id,
          title: merge.merge_title_field,
          message: merge.merge_message_field,
        });
        return answerOf(merged, () => undefined);
      }
      case "GET /git/refs/pull/N/head": {
        await this.#moveHead(number);
        const ref = `refs/pull/${number}/head`;
        return answerOf(await forge.getPullRequest(repo, number), ({ headSha }) => [
          { ref, object: { type: "commit", sha: this.#pullRefs.get(number) ?? headSha } },
        ]);
      }
      case "GET /issues": {
        const text = query.get("q");
        const items =
          text === null ? await forge.listOpenItems(repo) : await forge.searchItems(repo, text);
        return answerOf(items, (found) => found.map(itemJson));
      }
      case "GET /issues/N": {
        const read = await forge.getItems(repo, [number]);
        if (!read.ok) return refused(read);
        const [item] = read.value;
        return item === undefined
          ? { status: 404, body: { message: "not found" } }
          : answered({
              ...itemJson(item),
              body: item.body,
              labels: await this.#labelsOf(number),
            });
      }
      case "GET ":
        return answered({});
      case "GET /issues/N/comments":
        return answered([]);
      case "GET /commits/status":
        return this.#statuses(/\/commits\/([^/]+)/.exec(call)?.[1]);
      case "GET /branches":
        return answered({ enable_status_check: false, status_check_contexts: [] });
      case "DELETE /branches": {
        const branch = decodeURIComponent(call.slice("DELETE /branches/".length));
        const deleted = await forge.deleteBranch(repo, branch);
        return deleted.ok ? { status: 204 } : refused(deleted);
      }
      default:
        this.#unknown.push(call);
        return { status: 501, body: { message: `unknown call ${call}` } };
    }
  }

  /** The labels of an issue; none for a pull request. */
  async #labelsOf(number: number) {
    const issue = await this.forge.getIssue(this.repo, number);
    const names = issue.ok ? issue.value.labels : [];
    return names.map((name) => {
      const id = this.#labelIds.get(name) ?? this.#labelIds.size + 1;
      this.#labelIds.set(name, id);
      return { id, name };
    });
  }

  /** The current head of the branch of a pull request; an open one follows it. */
  async #moveHead(number: number): Promise<string | undefined> {
    const read = await this.forge.getPullRequest(this.repo, number);
    if (!read.ok) return undefined;
    const live = await this.git.branchHead(read.value.head);
    if (live !== undefined) this.forge.setBranchHead(this.repo, read.value.head, live);
    return live;
  }

  async #pull(number: number): Promise<Answer> {
    const live = await this.#moveHead(number);
    return answerOf(await this.forge.getPullRequest(this.repo, number), (pr) => ({
      number,
      title: pr.title,
      body: pr.body,
      state: pr.state === "open" ? "open" : "closed",
      merged: pr.state === "merged",
      merge_commit_sha: pr.mergeSha ?? null,
      head: {
        label: pr.head,
        ref: live === undefined ? `refs/pull/${number}/head` : pr.head,
        sha: live ?? pr.headSha,
        repo: { id: 1 },
      },
      base: { ref: pr.base, repo: { id: 1 } },
      html_url: pr.url,
    }));
  }

  async #statuses(sha: string | undefined): Promise<Answer> {
    const items = await this.forge.listOpenItems(this.repo);
    if (!items.ok) return refused(items);
    for (const { number, kind } of items.value) {
      if (kind !== "pull-request") continue;
      const pr = await this.forge.getPullRequest(this.repo, number);
      if (!pr.ok || pr.value.headSha !== sha) continue;
      return answerOf(await this.forge.getChecks(this.repo, number), ({ checks }) => ({
        statuses: checks.map((c) => ({ context: c.name, status: c.state, target_url: null })),
      }));
    }
    return answered({ statuses: [] });
  }
}
