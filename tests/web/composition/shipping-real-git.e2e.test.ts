import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ok } from "@livespec/contracts";
import { systemClock } from "@livespec/contracts/system";
import {
  type GitServer,
  startGitServer,
} from "../../../packages/repo-git/tests/support/http-git-server.ts";
import {
  cleanupTemp,
  isolatedGitEnv,
  makeTemp,
} from "../../../packages/repo-git/tests/support/temp.ts";
import {
  CAP,
  GREEN,
  REPO,
  pullIn,
  setupShipping,
} from "../../../packages/shipping/tests/server/test-support.ts";
import { GiteaApi } from "./support/gitea-api.ts";
import { BRANCH, mergeInto, must, openRealGit, type MergeKind } from "./support/real-git.ts";

const auth = { username: "alice", token: "s3cret-token-value" };
let base: string;
let env: Record<string, string>;
let server: GitServer;

beforeAll(async () => {
  base = makeTemp("shipping-real-git-");
  mkdirSync(join(base, "home"));
  env = isolatedGitEnv(join(base, "home"));
  server = await startGitServer({ root: join(base, "srv"), ...auth });
});
afterAll(async () => {
  await server.stop();
  cleanupTemp();
});

/** The service on real git and the Gitea adapter; the merges of the forge are real commits. */
async function world(name: string) {
  const remote = `acme/${name}`;
  const remoteDir = join(base, "srv", `${remote}.git`);
  await server.seed(remote, { "README.md": "# app\n" });
  const root = join(makeTemp("shipping-real-git-"), "projects");
  const url = server.url(remote);
  const git = await openRealGit({ root, name, url, auth, env, changeId: CAP });
  const hooks: { aroundPush?: ((push: () => Promise<void>) => Promise<void>) | undefined } = {};
  const mergeShas = new Map<number, string>();
  let api: GiteaApi | undefined;
  const h = await setupShipping({
    repo: {
      ...git.repo,
      exportAndPush: async (id) => {
        const around = hooks.aroundPush;
        hooks.aroundPush = undefined;
        if (around === undefined) return git.repo.exportAndPush(id);
        await around(async () => must(await git.repo.exportAndPush(id)));
        return ok(undefined);
      },
    },
    forge: (inner) => {
      const read = inner.getPullRequest.bind(inner);
      inner.getPullRequest = async (repo, n) => {
        const pr = await read(repo, n);
        const mergeSha = mergeShas.get(n);
        return pr.ok && mergeSha !== undefined ? ok({ ...pr.value, mergeSha }) : pr;
      };
      const squash = inner.squashMerge.bind(inner);
      inner.squashMerge = async (repo, n, opts) => {
        const merged = await squash(repo, n, opts);
        if (!merged.ok) return merged;
        const sha = mergeInto(remoteDir, env, "squash", opts.expectedHeadSha);
        mergeShas.set(n, sha);
        return ok({ sha });
      };
      const branchHead = async (branch: string) =>
        (await server.branchHead(remote, branch)) ?? undefined;
      api = new GiteaApi(inner, REPO, { branchHead });
      const create = inner.createPullRequest.bind(inner);
      inner.createPullRequest = async (repo, pr) => {
        inner.setBranchHead(repo, pr.head, (await branchHead(pr.head)) ?? "");
        return create(repo, pr);
      };
      const forge = api.adapter(systemClock);
      return { forProject: async () => ok({ forge, repo: REPO, base: "main" }) };
    },
  });
  if (api === undefined) throw new Error("the service has no forge");
  const mergeOnForge = (kind: MergeKind, n: number, head: string) => {
    h.forge.mergeOnForge(REPO, n);
    mergeShas.set(n, mergeInto(remoteDir, env, kind, head));
  };
  const onMain = () => git.run(remoteDir, "ls-tree", "--name-only", "main").split("\n");
  return { h, git, gitea: api, hooks, mergeOnForge, onMain, remote };
}

const KINDS = ["squash", "rebase"] as const;

test.each(KINDS)("Merged on the forge during a push (%s)", async (kind) => {
  const { h, git, gitea, hooks, mergeOnForge, onMain, remote } = await world(`push-${kind}`);
  try {
    git.commit(git.dir, "cap.ts");
    await h.approve(1);
    const c1 = pullIn(await h.shipment()).headSha;
    await server.addCommit(remote, "main", { "moved.ts": "moved\n" });
    const c2 = git.commit(git.dir, "late.ts");
    hooks.aroundPush = async (push) => {
      mergeOnForge(kind, 1, c1);
      await push();
      gitea.movePullRef(1, c2);
    };
    await h.approve(2);
    await h.service.sync();

    expect(await h.shipment()).toMatchObject({
      stage: "open",
      pull: { number: 2, headSha: c2, state: "open" },
    });
    await h.runEffects();
    expect(h.changes.recorded).toEqual([]);
    expect(existsSync(join(git.dir, "late.ts"))).toBe(true);
    expect(await server.branchHead(remote, BRANCH)).toBe(c2);
    expect(onMain()).not.toContain("late.ts");

    h.setChecks(GREEN, 2);
    const merged = await h.merge({ headSha: c2 });
    expect(merged).toMatchObject({ ok: true, value: { stage: "merged" } });
    await h.runEffects();
    expect(onMain()).toContain("late.ts");
    expect(existsSync(git.dir)).toBe(false);
  } finally {
    await h.dispose();
    gitea.expectOnlyKnownCalls();
  }
});

test.each(KINDS)("Merged on the forge (%s)", async (kind) => {
  const { h, git, mergeOnForge, remote } = await world(`merged-${kind}`);
  try {
    git.commit(git.dir, "cap.ts");
    git.commit(git.dir, "more.ts");
    await h.approve(1);
    const { headSha } = pullIn(await h.shipment());
    await server.addCommit(remote, "main", { "moved.ts": "moved\n" });
    mergeOnForge(kind, 1, headSha);
    h.clock.advance(300_000);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", pull: { headSha } });
    await h.runEffects();
    expect(existsSync(git.dir)).toBe(false);
  } finally {
    await h.dispose();
  }
});
