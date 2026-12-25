import { afterEach, beforeEach, expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
import { CAP, GREEN, P1, codeOf, setupShipping, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
});
afterEach(() => h.dispose());

test("Refused merge is traced", async () => {
  await h.approve(1);
  h.setChecks([{ name: "ci-ok", state: "pending" }]);
  expect(codeOf(await h.merge())).toBe("checks-pending");
  expect(h.tracer.spans.at(-1)).toEqual({
    name: "shipping.merge",
    attributes: { "change.id": CAP, "error.code": "checks-pending" },
  });
});

test("every operation has its span, with the change id of the change it works on", async () => {
  await h.approve(1);
  await h.service.sync();
  await h.service.shipments(P1);
  expect(h.tracer.spans).toEqual([
    { name: "shipping.publishApproved", attributes: { "change.id": CAP } },
    { name: "shipping.sync", attributes: {} },
    { name: "shipping.syncChange", attributes: { "change.id": CAP } },
    { name: "shipping.syncChange", attributes: { "change.id": CAP } },
    { name: "shipping.shipments", attributes: { "project.id": P1 } },
  ]);
});

const recorded = async () =>
  JSON.stringify([h.logger.logs, h.tracer.spans, h.bus.published, await h.shipment()]);

test("Token stays out of logs", async () => {
  h.git.failNext("exportAndPush", "push-rejected", "https://x:secret-token@forge.test refused");
  await h.approve(1);
  expect((await h.shipment())?.problem?.code).toBe("push-rejected");
  expect(h.tracer.spans.at(-1)?.attributes["error.code"]).toBe("push-rejected");
  expect(await recorded()).not.toContain("secret-token");
});

test("texts of the forge, the clone and the documents stay out of logs and problems", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  h.shipForge.intercept("getPullRequest", async () =>
    err(domainError("unavailable", "secret-token")),
  );
  await h.service.sync();
  h.git.failNext("updateMain", "dirty", "secret-token");
  await h.merge();
  h.changes.issues.set(CAP, [{ code: "invalid-docs", message: "secret-token", subject: "Cap" }]);
  await h.service.sync();
  expect((await h.shipment())?.stage).toBe("unrecorded");
  expect(await recorded()).not.toContain("secret-token");
});
