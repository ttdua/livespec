import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { domainError, err, ok, type ChangeId } from "@livespec/contracts";
import { shippingEffect, type ShippingEffectKind } from "../../src/domain/effects.ts";
import { createChangeQueue } from "../../src/server/change-queue.ts";
import { shippingEffectHandlers } from "../../src/server/effect-handlers.ts";
import { createShippingService } from "../../src/server/shipping-service.ts";
import {
  CAP,
  GREEN,
  OTHER,
  P1,
  REPO,
  gateId,
  must,
  pullIn,
  setupShipping,
  type Harness,
} from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
});
afterEach(() => h.dispose());

const BRANCH = "livespec/per-ip-cap";

/** Publishes and merges a change; its effects are stored and not run. */
async function ship(id: ChangeId = CAP, head = "c1"): Promise<number> {
  await h.approve(1, id);
  const { number } = pullIn(await h.shipment(id));
  h.setChecks(GREEN, number);
  expect(must(await h.merge({ changeId: id, headSha: head })).stage).toBe("merged");
  return number;
}
/** Delivers one effect of a change again, as the outbox may. */
const deliver = (kind: ShippingEffectKind, id: ChangeId = CAP, deps = h.deps) =>
  shippingEffectHandlers(deps)[kind]({
    id: 1,
    ...shippingEffect(kind, { projectId: P1, changeId: id }),
  });
const comments = async (n: number) => (await h.issue(n)).comments.map((c) => c.body);
const argsOf = (op: string) => h.shipForge.calls.filter((c) => c.op === op).map((c) => c.args[1]);
const link = (id: ChangeId, ...numbers: number[]) => h.issueLinks.links.set(id, numbers);
const marker = (id: ChangeId) => `<!-- livespec:change:${id}:close-issues:12 -->`;
const warnings = () => h.logger.logs.filter((l) => l.level === "warn");
const issueWarnings = () => warnings().filter((l) => l.msg === "issue step failed");
const createPull = async (base: string) =>
  must(await h.forge.createPullRequest(REPO, { title: "t", body: "", head: BRANCH, base })).number;

describe("closing issues after a merge", () => {
  test("Last change closes the issue", async () => {
    h.addChange(OTHER, "other", "Other", "o1");
    await h.addIssue(12);
    link(CAP, 12);
    link(OTHER, 12);
    await ship();
    await h.runEffects();
    expect(await h.issue(12)).toMatchObject({ state: "open", comments: [] });
    const number = await ship(OTHER, "o1");
    await h.runEffects();
    expect((await h.issue(12)).state).toBe("closed");
    const bodies = await comments(12);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEndWith(
      `Merged in #${number}: other, per-ip-cap.\n\n${marker(OTHER)}\n${marker(CAP)}`,
    );
    expect(await h.openEffects()).toEqual([]);
  });

  test("Issue with another open change stays open", async () => {
    h.addChange(OTHER, "c", "Change C", "o1");
    await h.addIssue(12, ["livespec:c"]);
    link(CAP, 12);
    await ship();
    await h.runEffects();
    expect(await h.issue(12)).toMatchObject({ state: "open", comments: [] });
  });

  test("Issue created by a Shaping", async () => {
    h.changes.update(CAP, { fromShaping: true });
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    await h.addIssue(13);
    await ship();
    await h.runEffects();
    expect((await h.issue(12)).state).toBe("closed");
    expect(await comments(12)).toHaveLength(1);
    expect(await h.issue(13)).toMatchObject({ state: "open", comments: [] });
  });

  test("one not-found of the issue list does not drop the labelled issues", async () => {
    h.changes.update(CAP, { fromShaping: true });
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    h.forge.failNext("listOpenIssues", "not-found");
    await h.approve(1);
    const { number } = pullIn(await h.shipment());
    expect((await h.pullRequest(number)).body).toEndWith("Refs #12");
    h.setChecks(GREEN, number);
    h.forge.failNext("listOpenIssues", "not-found");
    must(await h.merge({ headSha: "c1" }));
    expect(h.shipForge.calls.find((c) => c.op === "squashMerge")?.args[2]).toMatchObject({
      message: "Refs #12",
    });
    h.forge.failNext("listOpenIssues", "not-found");
    await h.runEffects();
    expect((await h.issue(12)).state).toBe("closed");
  });

  test("Repeat after the comment", async () => {
    await h.addIssue(12);
    link(CAP, 12);
    await ship();
    h.forge.failNext("closeIssue", "unavailable");
    await h.runEffects();
    expect(await h.openEffects()).toEqual([
      { kind: "shipping.close-issues", last_error: "closeIssue failed: unavailable" },
    ]);
    h.clock.advance(60_000);
    await h.runEffects();
    expect((await h.issue(12)).state).toBe("closed");
    expect(await comments(12)).toHaveLength(1);
    expect(await h.openEffects()).toEqual([]);
  });

  test.each(["livespec:old-name", "livespec:"])(
    "Label of an unknown change (%s)",
    async (label) => {
      await h.addIssue(12, [label]);
      link(CAP, 12);
      await ship();
      await h.runEffects();
      expect((await h.issue(12)).state).toBe("closed");
    },
  );

  test("Abandoned change does not keep an issue open", async () => {
    h.addChange(OTHER, "b", "Change B", "o1");
    h.changes.update(OTHER, { stage: "abandoned" });
    await h.addIssue(12);
    link(CAP, 12);
    link(OTHER, 12);
    await ship();
    await h.runEffects();
    expect((await h.issue(12)).state).toBe("closed");
    expect((await comments(12))[0]).toContain(": per-ip-cap.");
  });

  test("a closed issue and one unknown on the forge are left alone", async () => {
    await h.addIssue(12);
    must(await h.forge.closeIssue(REPO, 12));
    await h.addIssue(14);
    link(CAP, 12, 13, 14);
    await ship();
    await h.runEffects();
    expect(await comments(12)).toEqual([]);
    expect((await h.issue(14)).state).toBe("closed");
    expect(await h.openEffects()).toEqual([]);
  });

  test.each(["comment", "closeIssue"] as const)(
    "an issue deleted before its %s is done",
    async (op) => {
      await h.addIssue(12);
      link(CAP, 12);
      await ship();
      h.forge.failNext(op, "not-found");
      await h.runEffects();
      expect(await h.openEffects()).toEqual([]);
    },
  );

  test("two merged changes with pending effects write one comment", async () => {
    h.addChange(OTHER, "other", "Other", "o1");
    await h.addIssue(12);
    link(CAP, 12);
    link(OTHER, 12);
    const number = await ship();
    await ship(OTHER, "o1");
    h.forge.failNext("closeIssue", "unavailable");
    await expect(deliver("shipping.close-issues")).rejects.toThrow("closeIssue failed");
    await deliver("shipping.close-issues", OTHER);
    expect((await h.issue(12)).state).toBe("closed");
    const bodies = await comments(12);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEndWith(
      `Merged in #${number}: other, per-ip-cap.\n\n${marker(OTHER)}\n${marker(CAP)}`,
    );
  });

  test("a reopened issue gets a new comment from a change merged later", async () => {
    await h.addIssue(12);
    link(CAP, 12);
    await ship();
    await h.runEffects();
    h.addChange(OTHER, "other", "Other", "o1");
    link(OTHER, 12);
    await ship(OTHER, "o1");
    h.shipForge.intercept("getIssue", async () => ok({ ...(await h.issue(12)), state: "open" }));
    await h.runEffects();
    const bodies = await comments(12);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).not.toContain(marker(OTHER));
    expect(bodies[1]).toContain(marker(OTHER));
  });

  test("an open change linked while the issue is read keeps it open", async () => {
    h.addChange(OTHER, "other", "Other", "o1");
    await h.addIssue(12);
    link(CAP, 12);
    await ship();
    h.shipForge.intercept("getIssue", async (run) => {
      link(OTHER, 12);
      return run();
    });
    await h.runEffects();
    expect(await h.issue(12)).toMatchObject({ state: "open", comments: [] });
  });

  test("an issue unlinked from the change while it is read is left alone", async () => {
    await h.addIssue(12);
    link(CAP, 12);
    await ship();
    h.shipForge.intercept("getIssue", async (run) => {
      link(CAP);
      return run();
    });
    await h.runEffects();
    expect(await h.issue(12)).toMatchObject({ state: "open", comments: [] });
  });

  test.each(["getIssue", "comment", "closeIssue"] as const)(
    "a failed %s of one issue does not hold back the next, and the first failure is thrown",
    async (op) => {
      for (const n of [12, 13, 14]) await h.addIssue(n);
      link(CAP, 12, 13, 14);
      await ship();
      h.forge.failNext(op, "unavailable");
      h.forge.failNext(op, "rate-limited");
      await expect(deliver("shipping.close-issues")).rejects.toThrow(
        new Error(`${op} failed: unavailable`),
      );
      expect((await h.issue(14)).state).toBe("closed");
      await deliver("shipping.close-issues");
      for (const n of [12, 13, 14]) {
        expect((await h.issue(n)).state).toBe("closed");
        expect(await comments(n)).toHaveLength(1);
      }
    },
  );

  /** Publishes and merges a change linked to the open issues 12, 13 and 14. */
  const shipThreeIssues = async () => {
    for (const n of [12, 13, 14]) await h.addIssue(n);
    link(CAP, 12, 13, 14);
    await ship();
  };
  test("Two issues fail", async () => {
    await shipThreeIssues();
    h.forge.failNext("closeIssue", "unavailable");
    h.forge.failNext("closeIssue", "unauthorized");
    await expect(deliver("shipping.close-issues")).rejects.toThrow(
      new Error("closeIssue failed: unavailable"),
    );
    expect(warnings().map(({ msg, fields }) => ({ msg, fields }))).toEqual([
      {
        msg: "issue step failed",
        fields: { changeId: CAP, issue: 13, operation: "closeIssue", code: "unauthorized" },
      },
    ]);
    expect((await h.issue(14)).state).toBe("closed");
  });

  test("a further failure that no operation answered is logged by its error name", async () => {
    await shipThreeIssues();
    h.forge.failNext("closeIssue", "unavailable");
    h.shipForge.intercept("getIssue", async (run) => {
      h.shipForge.intercept("getIssue", async () => {
        throw new TypeError("s3cret");
      });
      return run();
    });
    await expect(deliver("shipping.close-issues")).rejects.toThrow(
      new Error("closeIssue failed: unavailable"),
    );
    expect(issueWarnings().map((l) => l.fields)).toEqual([
      { changeId: CAP, issue: 13, error: "TypeError" },
    ]);
    expect(JSON.stringify(h.logger.logs)).not.toContain("s3cret");
  });

  test("a caught value that is not an Error is rethrown as it was caught", async () => {
    await h.addIssue(12);
    link(CAP, 12);
    await ship();
    const odd: unknown = "odd";
    h.shipForge.intercept("getIssue", async () => {
      throw odd;
    });
    await expect(deliver("shipping.close-issues")).rejects.toBe("odd");
  });

  test("One issue fails", async () => {
    await shipThreeIssues();
    h.forge.failNext("closeIssue", "unavailable");
    await expect(deliver("shipping.close-issues")).rejects.toThrow(
      new Error("closeIssue failed: unavailable"),
    );
    expect(issueWarnings()).toEqual([]);
    expect((await h.issue(14)).state).toBe("closed");
  });

  test("a lost access does not end the closing of issues", async () => {
    await h.addIssue(12);
    link(CAP, 12);
    await ship();
    h.shipForge.isHidden = true;
    await expect(deliver("shipping.close-issues")).rejects.toThrow("getIssue failed: not-found");
    h.shipForge.isHidden = false;
    await deliver("shipping.close-issues");
    expect((await h.issue(12)).state).toBe("closed");
    expect(await comments(12)).toHaveLength(1);
  });

  test("a lost access at the closeIssue fails the effect, and the retry comments once", async () => {
    await h.addIssue(12);
    link(CAP, 12);
    await ship();
    h.shipForge.intercept("closeIssue", async (run) => {
      h.shipForge.isHidden = true;
      return run();
    });
    await expect(deliver("shipping.close-issues")).rejects.toThrow("closeIssue failed: not-found");
    h.shipForge.isHidden = false;
    await deliver("shipping.close-issues");
    expect((await h.issue(12)).state).toBe("closed");
    expect(await comments(12)).toHaveLength(1);
  });

  test("a merged change without issues makes no forge call for them", async () => {
    await ship();
    h.shipForge.failure = "unavailable";
    await deliver("shipping.close-issues");
  });
});

describe("clean-up after a merge", () => {
  test("Branch and worktrees removed", async () => {
    await ship();
    await h.runEffects();
    expect(h.git.removals).toEqual([{ id: CAP, mergedHead: "c1" }]);
    expect(argsOf("deleteBranch")).toEqual([BRANCH]);
    expect(warnings()).toEqual([]);
  });

  test.each(["Unmerged work is kept", "Unmerged unit branch is kept"])("%s", async () => {
    await ship();
    h.git.local = "kept";
    await h.runEffects();
    expect(argsOf("deleteBranch")).toEqual([BRANCH]);
    expect(warnings().map((l) => l.fields)).toEqual([{ changeId: CAP }]);
  });

  test("Repeated clean-up", async () => {
    await ship();
    await deliver("shipping.clean-up");
    await deliver("shipping.clean-up");
    expect(h.git.removals).toHaveLength(2);
  });

  test("Local removal fails", async () => {
    await ship();
    h.git.failNext("removeLocal", "failed");
    await h.runEffects();
    expect(await h.openEffects()).toEqual([
      { kind: "shipping.clean-up", last_error: "removeLocal failed: failed" },
    ]);
    expect(argsOf("deleteBranch")).toEqual([BRANCH]);
    expect(h.git.removals).toEqual([]);
    h.clock.advance(3_600_000);
    await h.runEffects();
    expect(h.git.removals).toEqual([{ id: CAP, mergedHead: "c1" }]);
    expect(await h.openEffects()).toEqual([]);
  });

  test("a clean-up whose local and remote steps fail names both", async () => {
    await ship();
    h.git.failNext("removeLocal", "failed", "secret-token");
    h.forge.failNext("deleteBranch", "unavailable");
    await expect(deliver("shipping.clean-up")).rejects.toThrow(
      new Error("deleteBranch failed: unavailable; removeLocal failed: failed"),
    );
  });

  test("a failed remote deletion does not hold back the local removal", async () => {
    await ship();
    h.forge.failNext("deleteBranch", "unavailable");
    await expect(deliver("shipping.clean-up")).rejects.toThrow("deleteBranch failed");
    expect(h.git.removals).toHaveLength(1);
  });

  test("a failed step throws its operation and code only", async () => {
    await ship();
    h.git.failNext("removeLocal", "git-failed", "secret-token");
    await expect(deliver("shipping.clean-up")).rejects.toThrow(
      new Error("removeLocal failed: git-failed"),
    );
    h.shipForge.intercept("deleteBranch", async () =>
      err(domainError("unauthorized", "secret-token")),
    );
    await expect(deliver("shipping.clean-up")).rejects.toThrow(
      new Error("deleteBranch failed: unauthorized"),
    );
  });

  test("kept work is reported also when the remote deletion fails", async () => {
    await ship();
    h.git.local = "kept";
    h.forge.failNext("deleteBranch", "unavailable");
    await expect(deliver("shipping.clean-up")).rejects.toThrow("deleteBranch failed");
    expect(warnings().map((l) => l.fields)).toEqual([{ changeId: CAP }]);
  });

  test("a clone that is gone has nothing to remove", async () => {
    await ship();
    h.git.failNext("removeLocal", "not-found");
    await deliver("shipping.clean-up");
    expect(argsOf("deleteBranch")).toEqual([BRANCH]);
  });
});

describe("clean-up after an abandon", () => {
  test("Abandon with a pull request", async () => {
    await h.addIssue(12, [BRANCH.replace("/", ":"), "bug"]);
    link(CAP, 12);
    await h.approve(1);
    const { number } = pullIn(await h.shipment());
    await h.abandon();
    await h.runEffects();
    expect((await h.pullRequest(number)).state).toBe("closed");
    expect(await h.issue(12)).toMatchObject({ state: "open", labels: ["bug"] });
    const bodies = await comments(12);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toEndWith(
      `Change per-ip-cap was abandoned.\n\n<!-- livespec:change:${CAP}:release:12 -->`,
    );
    expect(h.git.removals).toEqual([]);
    expect(argsOf("deleteBranch")).toEqual([]);
    await deliver("shipping.release");
    expect(await comments(12)).toHaveLength(1);
  });

  test("Pull request merged unseen", async () => {
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    await h.approve(1);
    h.forge.mergeOnForge(REPO, pullIn(await h.shipment()).number);
    await h.abandon();
    await h.runEffects();
    expect(h.shipForge.count("closePullRequest")).toBe(0);
    expect((await h.issue(12)).labels).toEqual([]);
    expect(await comments(12)).toHaveLength(1);
  });

  test("a pull request stored as merged is not read, and the issues are released", async () => {
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    await h.approve(1);
    const { number } = pullIn(await h.shipment());
    h.changes.issues.set(CAP, [{ code: "invalid-docs", message: "text", subject: "Per-IP cap" }]);
    h.forge.mergeOnForge(REPO, number);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "unrecorded", pull: { state: "merged" } });
    await h.abandon();
    h.shipForge.intercept("getPullRequest", async () =>
      err(domainError("unavailable", "the merged head is not readable", { head: BRANCH })),
    );
    await deliver("shipping.release");
    expect((await h.issue(12)).labels).toEqual([]);
    expect(await comments(12)).toHaveLength(1);
  });

  /** Answers every read of a pull request with `unavailable` and `details`. */
  const failEveryRead = (details?: Record<string, unknown>) => {
    const fail = async () => {
      h.shipForge.intercept("getPullRequest", fail);
      return err(domainError("unavailable", "the merged head is not readable", details));
    };
    h.shipForge.intercept("getPullRequest", fail);
  };

  test("a pull request merged unseen whose merged head is unreadable counts as merged", async () => {
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    await h.approve(1);
    h.forge.mergeOnForge(REPO, pullIn(await h.shipment()).number);
    await h.abandon();
    expect(await h.shipment()).toMatchObject({ pull: { state: "open" } });
    failEveryRead({ head: BRANCH });
    await h.runEffects();
    expect(await h.openEffects()).toEqual([]);
    expect(h.shipForge.count("closePullRequest")).toBe(0);
    expect((await h.issue(12)).labels).toEqual([]);
    expect(await comments(12)).toHaveLength(1);
  });

  test("an unavailable read that names no merged head fails the release", async () => {
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    await h.approve(1);
    await h.abandon();
    failEveryRead();
    await h.runEffects();
    expect(await h.openEffects()).toEqual([
      { kind: "shipping.release", last_error: "getPullRequest failed: unavailable" },
    ]);
    expect(await comments(12)).toEqual([]);
  });

  test("a listed pull request that merges before its read does not hold back the others", async () => {
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(1);
    h.forge.setBranchHead(REPO, BRANCH, "c1");
    const merged = await createPull("main");
    const open = await createPull("release");
    await h.abandon();
    h.shipForge.intercept("getPullRequest", async () => {
      h.forge.mergeOnForge(REPO, merged);
      return err(domainError("unavailable", "the merged head is not readable", { head: BRANCH }));
    });
    await deliver("shipping.release");
    expect(argsOf("closePullRequest")).toEqual([open]);
    expect((await h.pullRequest(open)).state).toBe("closed");
  });

  test("Abandon before any pull request", async () => {
    h.changes.update(CAP, { stage: "not-started" });
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    await h.abandon();
    await h.runEffects();
    expect((await h.issue(12)).labels).toEqual([]);
    expect(await comments(12)).toHaveLength(1);
    expect(h.shipForge.count("listOpenItems")).toBe(0);
  });

  test("an issue made by a Shaping is released", async () => {
    h.changes.update(CAP, { fromShaping: true });
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    await h.abandon();
    await h.runEffects();
    expect(await h.issue(12)).toMatchObject({ state: "open", labels: [] });
    expect(await comments(12)).toHaveLength(1);
  });

  test("an issue without the label gets the comment and no label call", async () => {
    await h.addIssue(12, ["bug"]);
    link(CAP, 12);
    await h.abandon();
    await h.runEffects();
    expect(await comments(12)).toHaveLength(1);
    expect(h.shipForge.count("removeLabel")).toBe(0);
  });

  test("Forge unreachable during the abandon", async () => {
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    await h.approve(1);
    const { number } = pullIn(await h.shipment());
    h.shipForge.failure = "unavailable";
    expect(await h.abandon()).toBe("done");
    await h.runEffects();
    expect(await h.openEffects()).toEqual([
      { kind: "shipping.release", last_error: "forProject failed: unavailable" },
    ]);
    h.shipForge.failure = undefined;
    h.clock.advance(60_000);
    await h.runEffects();
    expect((await h.pullRequest(number)).state).toBe("closed");
    expect((await h.issue(12)).labels).toEqual([]);
    expect(await h.openEffects()).toEqual([]);
  });

  /** Delivers the due effects without access to the repository, then again with it. */
  const failsThenEnds = async (lastError: string) => {
    h.shipForge.isHidden = true;
    await h.runEffects();
    expect(await h.openEffects()).toEqual([{ kind: "shipping.release", last_error: lastError }]);
    h.shipForge.isHidden = false;
    h.clock.advance(60_000);
    await h.runEffects();
    expect(await h.openEffects()).toEqual([]);
  };

  test("Access lost during the abandon", async () => {
    await h.approve(1);
    const { number } = pullIn(await h.shipment());
    await h.abandon();
    await failsThenEnds("getPullRequest failed: not-found");
    expect((await h.pullRequest(number)).state).toBe("closed");
  });

  test("a lost access is no empty list of pull requests", async () => {
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(1);
    h.forge.setBranchHead(REPO, BRANCH, "c1");
    const number = await createPull("main");
    await h.abandon();
    await failsThenEnds("findPulls failed: not-found");
    expect((await h.pullRequest(number)).state).toBe("closed");
  });

  test("a lost access between the list and the read of a pull request fails the release", async () => {
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(1);
    h.forge.setBranchHead(REPO, BRANCH, "c1");
    const number = await createPull("main");
    await h.abandon();
    h.shipForge.intercept("getPullRequest", async (run) => {
      h.shipForge.isHidden = true;
      return run();
    });
    await expect(deliver("shipping.release")).rejects.toThrow("findPulls failed: not-found");
    h.shipForge.isHidden = false;
    await deliver("shipping.release");
    expect((await h.pullRequest(number)).state).toBe("closed");
  });

  test("a lost access at the closePullRequest of a found one fails the release", async () => {
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(1);
    h.forge.setBranchHead(REPO, BRANCH, "c1");
    const number = await createPull("main");
    await h.abandon();
    expect((await h.shipment())?.pull).toBeUndefined();
    h.shipForge.intercept("closePullRequest", async (run) => {
      h.shipForge.isHidden = true;
      return run();
    });
    await expect(deliver("shipping.release")).rejects.toThrow("closePullRequest failed: not-found");
    h.shipForge.isHidden = false;
    await deliver("shipping.release");
    expect((await h.pullRequest(number)).state).toBe("closed");
    expect(await comments(12)).toHaveLength(1);
  });

  test("a lost access is no deleted issue", async () => {
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    await h.abandon();
    await failsThenEnds("getIssue failed: not-found");
    expect((await h.issue(12)).labels).toEqual([]);
    expect(await comments(12)).toHaveLength(1);
  });

  test("a lost access is no empty list of the issues of a Shaping", async () => {
    h.changes.update(CAP, { fromShaping: true });
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    await h.abandon();
    await failsThenEnds("listOpenIssues failed: not-found");
    expect((await h.issue(12)).labels).toEqual([]);
  });

  test("issues that are gone while the repository is listed leave the linked ones", async () => {
    h.changes.update(CAP, { fromShaping: true });
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    await h.abandon();
    h.forge.failNext("listOpenIssues", "not-found");
    h.forge.failNext("listOpenIssues", "not-found");
    await h.runEffects();
    expect(await h.openEffects()).toEqual([]);
    expect((await h.issue(12)).labels).toEqual([]);
    expect(await comments(12)).toHaveLength(1);
  });

  test.each(["comment", "removeLabel"] as const)(
    "a lost access at the %s fails the release, and the retry comments once",
    async (op) => {
      await h.addIssue(12, ["livespec:per-ip-cap"]);
      link(CAP, 12);
      await h.abandon();
      h.shipForge.intercept(op, async (run) => {
        h.shipForge.isHidden = true;
        return run();
      });
      await expect(deliver("shipping.release")).rejects.toThrow(`${op} failed: not-found`);
      h.shipForge.isHidden = false;
      await deliver("shipping.release");
      expect((await h.issue(12)).labels).toEqual([]);
      expect(await comments(12)).toHaveLength(1);
    },
  );

  test("a retry after the comment removes the label without a second comment", async () => {
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    link(CAP, 12);
    await h.abandon();
    h.forge.failNext("removeLabel", "rate-limited");
    await expect(deliver("shipping.release")).rejects.toThrow("removeLabel failed: rate-limited");
    await deliver("shipping.release");
    expect((await h.issue(12)).labels).toEqual([]);
    expect(await comments(12)).toHaveLength(1);
  });

  test.each(["getIssue", "comment", "removeLabel"] as const)(
    "a failed %s of one issue does not hold back the release of the next",
    async (op) => {
      for (const n of [12, 13, 14]) await h.addIssue(n, ["livespec:per-ip-cap"]);
      link(CAP, 12, 13, 14);
      await h.abandon();
      h.forge.failNext(op, "unavailable");
      h.forge.failNext(op, "rate-limited");
      await expect(deliver("shipping.release")).rejects.toThrow(
        new Error(`${op} failed: unavailable`),
      );
      expect((await h.issue(14)).labels).toEqual([]);
      await deliver("shipping.release");
      for (const n of [12, 13, 14]) {
        expect((await h.issue(n)).labels).toEqual([]);
        expect(await comments(n)).toHaveLength(1);
      }
    },
  );

  test("a failed removeLabel of one issue is logged, and the next issue is released", async () => {
    for (const n of [12, 13, 14]) await h.addIssue(n, ["livespec:per-ip-cap"]);
    link(CAP, 12, 13, 14);
    await h.abandon();
    h.forge.failNext("removeLabel", "unavailable");
    h.forge.failNext("removeLabel", "unauthorized");
    await expect(deliver("shipping.release")).rejects.toThrow(
      new Error("removeLabel failed: unavailable"),
    );
    expect(issueWarnings().map((l) => l.fields)).toEqual([
      { changeId: CAP, issue: 13, operation: "removeLabel", code: "unauthorized" },
    ]);
    expect((await h.issue(14)).labels).toEqual([]);
  });

  test("Nothing on the forge", async () => {
    await h.abandon();
    h.shipForge.failure = "unavailable";
    await h.runEffects();
    expect(await h.openEffects()).toEqual([]);
    expect(h.shipForge.calls).toEqual([]);
  });

  test("a stored pull request that is gone from the forge counts as closed", async () => {
    await h.approve(1);
    await h.abandon();
    h.forge.failNext("getPullRequest", "not-found");
    await deliver("shipping.release");
    expect((await h.pullRequest()).state).toBe("closed");
  });

  test("every open pull request of the branch is closed, whatever its base", async () => {
    await h.approve(1);
    const stored = pullIn(await h.shipment()).number;
    const second = await createPull("release");
    const third = await createPull("next");
    h.forge.setBranchHead(REPO, "livespec/other", "o1");
    const foreign = must(
      await h.forge.createPullRequest(REPO, {
        title: "t",
        body: "",
        head: "livespec/other",
        base: "main",
      }),
    ).number;
    await h.abandon();
    await h.runEffects();
    for (const n of [stored, second, third]) expect((await h.pullRequest(n)).state).toBe("closed");
    expect((await h.pullRequest(foreign)).state).toBe("open");
  });
});

test("a foreign pull request that vanishes during the search does not hide ours", async () => {
  h.forge.setBranchHead(REPO, "livespec/other", "o1");
  const other = { title: "t", body: "", head: "livespec/other", base: "main" };
  expect(must(await h.forge.createPullRequest(REPO, other)).number).toBe(1);
  h.git.failNext("exportAndPush", "push-rejected");
  await h.approve(1);
  h.forge.setBranchHead(REPO, BRANCH, "c1");
  const ours = await createPull("main");
  await h.abandon();
  h.shipForge.intercept("getPullRequest", async () => err(domainError("not-found", "gone")));
  await deliver("shipping.release");
  expect((await h.pullRequest(ours)).state).toBe("closed");
});

describe("Stop during an abandoned publish", () => {
  /** The attempt that creates a pull request is abandoned and never gets the answer. */
  const stopWhileCreating = async (approval: number) => {
    h.shipForge.intercept("createPullRequest", async (run) => {
      await h.abandon();
      await run();
      throw new Error("stopped");
    });
    await expect(h.approve(approval)).rejects.toThrow("stopped");
  };
  const afterRestart = () => ({ ...h.deps, queue: createChangeQueue() });

  test("without a stored pull request", async () => {
    await stopWhileCreating(1);
    expect((await h.shipment())?.pull).toBeUndefined();
    await deliver("shipping.release", CAP, afterRestart());
    expect((await h.pullRequest(1)).state).toBe("closed");
  });

  test("with a stored closed one whose replacement was created", async () => {
    await h.approve(1);
    must(await h.forge.closePullRequest(REPO, 1));
    h.git.commit(CAP, "c2");
    await stopWhileCreating(2);
    expect(await h.shipment()).toMatchObject({ stage: "abandoned", pull: { number: 1 } });
    await deliver("shipping.release", CAP, afterRestart());
    expect((await h.pullRequest(2)).state).toBe("closed");
  });

  test("a publishing row stored after the abandon becomes abandoned", async () => {
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(1);
    h.changes.update(CAP, { stage: "abandoned" });
    await deliver("shipping.release", CAP, afterRestart());
    expect((await h.shipment())?.stage).toBe("abandoned");
    expect(h.eventTypes().at(-1)).toBe("shipment.changed");
  });
});

test("Fork with the same branch name", async () => {
  const theirs = { title: "per-ip-cap: Cap requests per IP", body: "theirs", head: BRANCH };
  const fork = h.forge.openForkPull(REPO, { ...theirs, base: "main" });
  h.shipForge.intercept("createPullRequest", async (run) => {
    await run();
    throw new Error("stopped");
  });
  await expect(h.approve(1)).rejects.toThrow("stopped");
  h.forge.failNext("createPullRequest", "conflict");
  await h.restart().publishApproved(CAP);
  const own = pullIn(await h.shipment()).number;
  expect(own).not.toBe(fork);
  await h.abandon();
  await h.runEffects();
  expect((await h.pullRequest(own)).state).toBe("closed");
  expect(await h.pullRequest(fork)).toMatchObject({ ...theirs, state: "open" });
});

test("a release started during a publish waits for it and closes its pull request", async () => {
  const service = createShippingService(h.deps);
  const creating = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<void>();
  h.shipForge.intercept("createPullRequest", async (run) => {
    const created = await run();
    creating.resolve();
    await answer.promise;
    return created;
  });
  h.forge.failNext("closePullRequest", "unavailable");
  h.gates.approve(CAP, gateId(1));
  const publishing = service.publishApproved(CAP);
  await creating.promise;
  await h.abandon();
  const calls = h.shipForge.calls.length;
  let released = false;
  const release = deliver("shipping.release").then(() => {
    released = true;
    return undefined;
  });
  await h.shipment();
  expect({ released, calls: h.shipForge.calls.length }).toEqual({ released: false, calls });
  answer.resolve();
  await publishing;
  await release;
  expect((await h.pullRequest(1)).state).toBe("closed");
});

const KINDS = ["shipping.close-issues", "shipping.clean-up", "shipping.release"] as const;

describe.each(KINDS)("%s", (kind) => {
  const arrange = async () => {
    await h.addIssue(12);
    link(CAP, 12);
    if (kind !== "shipping.release") return ship();
    await h.approve(1);
    return h.abandon();
  };

  test("a removed project ends it without a forge call", async () => {
    await arrange();
    h.shipForge.failure = "not-found";
    const calls = h.shipForge.calls.length;
    await deliver(kind);
    expect(h.shipForge.calls).toHaveLength(calls);
    expect(h.git.removals).toEqual([]);
    expect(h.logger.logs.at(-1)).toMatchObject({ level: "info", fields: { changeId: CAP, kind } });
  });

  test("a change that is gone ends it", async () => {
    await arrange();
    h.shipForge.failure = "unavailable";
    await deliver(kind, OTHER);
  });

  test("a project that cannot be reached makes it throw", async () => {
    await arrange();
    h.shipForge.failure = "not-connected";
    await expect(deliver(kind)).rejects.toThrow("forProject failed: not-connected");
  });

  test("a malformed payload makes it throw", async () => {
    const effect = { id: 1, kind, idempotencyKey: "k", payload: { projectId: P1 } };
    await expect(shippingEffectHandlers(h.deps)[kind](effect)).rejects.toThrow("malformed payload");
  });
});
