import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
import { createBed, type Bed } from "../testing/index.ts";
import { openOk, scoutRequest, stateOf, until } from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

describe("tracing", () => {
  test("Failed launch is traced", async () => {
    bed = await createBed();
    bed.port.create = async () => err(domainError("unavailable", "cannot start"));
    const id = await openOk(bed, scoutRequest());
    await until(async () => (await stateOf(bed, id)) === "failed");
    const span = bed.tracer.spans.find((s) => s.name === "session_pool.launch");
    expect(span?.attributes["error.code"]).toBe("unavailable");
  });

  test("Refused open is traced with its error code", async () => {
    bed = await createBed();
    await bed.pool.open({ ...scoutRequest(), role: "orchestrator" as never });
    const span = bed.tracer.spans.find((s) => s.name === "session_pool.open");
    expect(span?.attributes["error.code"]).toBe("invalid-role");
  });

  test("Commands run in session_pool spans", async () => {
    bed = await createBed();
    const id = await openOk(bed, scoutRequest());
    await bed.pool.close(id);
    const names = bed.tracer.spans.map((s) => s.name);
    expect(names).toContain("session_pool.open");
    expect(names).toContain("session_pool.close");
  });
});
