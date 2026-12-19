import { describe, expect, test } from "bun:test";
import { createGitFixture } from "../../../apps/web/src/lib/features/dev-fixture/server/git-fixture.ts";

const URL_ = "https://github.com/acme/api.git";
const DIR = "/home/u/ls_projects/acme/api";
const AUTH = { username: "octo", token: "tok-octo" };

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("git fixture", () => {
  test("succeed clones with a remote created on demand and reports 100", async () => {
    const fx = createGitFixture();
    const seen: number[] = [];
    const cloned = await fx.git.clone(URL_, DIR, AUTH, {
      onProgress: (p) => seen.push(p.percent),
    });
    expect(cloned.ok).toBe(true);
    expect(seen).toContain(100);
    expect((await fx.git.getConfig(DIR, "remote.origin.url")).ok).toBe(true);
  });

  test("pause-at:40 reports up to 40 and waits; release completes at 100", async () => {
    const fx = createGitFixture();
    fx.setBehaviour("pause-at:40");
    const seen: number[] = [];
    let done = false;
    const pending = fx.git.clone(URL_, DIR, AUTH, { onProgress: (p) => seen.push(p.percent) });
    void pending.then(() => (done = true));
    await tick();
    expect(seen).toEqual([40]);
    expect(done).toBe(false);
    fx.release();
    const result = await pending;
    expect(result.ok).toBe(true);
    expect(seen[0]).toBe(40);
    expect(seen).toContain(100);
  });

  test("abort while paused ends failed with details.cancelled", async () => {
    const fx = createGitFixture();
    fx.setBehaviour("pause-at:40");
    const abort = new AbortController();
    const pending = fx.git.clone(URL_, DIR, AUTH, { signal: abort.signal });
    await tick();
    abort.abort();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("failed");
      expect(result.error.details?.["cancelled"]).toBe(true);
    }
  });

  test("fail:unauthorized fails the clone with that code", async () => {
    const fx = createGitFixture();
    fx.setBehaviour("fail:unauthorized");
    const result = await fx.git.clone(URL_, DIR, AUTH);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("unauthorized");
  });

  test("existing pre-creates a clone with the same origin", async () => {
    const fx = createGitFixture();
    fx.know(URL_);
    fx.setBehaviour("existing");
    expect((await fx.git.status(DIR)).ok).toBe(true);
    const origin = await fx.git.getConfig(DIR, "remote.origin.url");
    expect(origin.ok && origin.value).toBe(URL_);
  });

  test("existing leaves an unknown directory alone", async () => {
    const fx = createGitFixture();
    fx.setBehaviour("existing");
    const status = await fx.git.status("/elsewhere/x/y");
    expect(status.ok).toBe(false);
  });

  test("reset releases a paused clone and starts a fresh git", async () => {
    const fx = createGitFixture();
    fx.setBehaviour("pause-at:10");
    const pending = fx.git.clone(URL_, DIR, AUTH);
    await tick();
    fx.reset();
    expect((await pending).ok).toBe(true);
    expect((await fx.git.status(DIR)).ok).toBe(false);
    const again = await fx.git.clone(URL_, DIR, AUTH);
    expect(again.ok).toBe(true);
  });

  test("later applies to every clone after the first", async () => {
    const fx = createGitFixture();
    fx.setBehaviour("fail:unauthorized", "succeed");
    const first = await fx.git.clone(URL_, DIR, AUTH);
    expect(first.ok).toBe(false);
    const second = await fx.git.clone(URL_, DIR, AUTH);
    expect(second.ok).toBe(true);
  });

  test("pause-at:40 stays paused until released", async () => {
    const fx = createGitFixture();
    fx.setBehaviour("pause-at:40");
    const seen: number[] = [];
    let settled = false;
    const pending = fx.git
      .clone(URL_, DIR, AUTH, { onProgress: (p) => seen.push(p.percent) })
      .then((result) => {
        settled = true;
        return result;
      });
    for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setImmediate(resolve));
    expect(seen).toEqual([40]);
    expect(settled).toBe(false);
    fx.release();
    expect((await pending).ok).toBe(true);
  });
});
