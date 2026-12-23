import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { InMemorySpecInit } from "../../../apps/web/src/lib/features/dev-fixture/server/in-memory-spec-init.ts";
import {
  unavailableSpecInit,
  type SpecInit,
} from "../../../apps/web/src/lib/features/settings/server/spec-init.ts";

const project = idOf("project", "p1");

test("unavailableSpecInit reports the reason and refuses to start", async () => {
  expect(await unavailableSpecInit.state(project)).toEqual({
    available: false,
    reason: "Spec init is not available yet.",
  });
  const started = await unavailableSpecInit.start(project);
  expect(started.ok === false && started.error.code).toBe("unavailable");
});

test("InMemorySpecInit starts a change once available", async () => {
  const init = new InMemorySpecInit();
  expect((await init.state()).available).toBe(false);
  init.setAvailable();
  expect(await init.state()).toEqual({ available: true, openChange: null });
  const started = await init.start(project);
  expect(started).toEqual({ ok: true, value: { id: "spec-init-1", name: "spec-init-fixture" } });
  expect(init.started).toEqual([project]);
});

test("InMemorySpecInit with an open change refuses with already-open", async () => {
  const fake = new InMemorySpecInit();
  const init: SpecInit = fake;
  fake.setAvailable({ id: "c1", name: "Init specs" });
  const started = await init.start(project);
  expect(started.ok === false && started.error.code).toBe("already-open");
  expect(fake.started).toEqual([]);
  expect(await init.state(project)).toEqual({
    available: true,
    openChange: { id: "c1", name: "Init specs" },
  });
});
