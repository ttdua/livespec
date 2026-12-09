import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import { sql } from "kysely";
import {
  buildLibrary,
  planRequest,
  recordingLogger,
  recordingTracer,
  p1,
  stdioServer,
} from "./test-support.ts";

const SECRET = "s3cret-value";
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

describe("secrets", () => {
  test("Value never reaches the database, logs or spans", async () => {
    const logger = recordingLogger();
    const tracer = recordingTracer();
    const b = await buildLibrary({ logger, tracer, values: { DOCS_TOKEN: SECRET } });
    cleanups.push(() => b.dispose());
    const { library, probe } = b;
    await library.addServer(stdioServer("docs", ["DOCS_TOKEN"]));
    probe.script("docs", ok([{ name: "t", description: "d" }]));
    await library.checkServer("docs");
    probe.script("docs", err(domainError("protocol-error", `rejected ${SECRET}`)));
    await library.checkServer("docs");
    probe.script("docs", ok([{ name: "t", description: `leaks ${SECRET}` }]));
    await library.checkServer("docs");
    await library.optIn(p1, "docs");
    await library.planSession(planRequest());

    const tables = await sql<{
      name: string;
    }>`select name from sqlite_master where type = 'table'`.execute(b.store.db);
    for (const { name } of tables.rows) {
      const cols = await sql<{ name: string }>`select name from pragma_table_info(${name})`.execute(
        b.store.db,
      );
      for (const { name: col } of cols.rows) {
        const hit = await sql<{
          n: number;
        }>`select count(*) as n from ${sql.table(name)} where instr(cast(${sql.ref(col)} as text), ${SECRET}) > 0`.execute(
          b.store.db,
        );
        expect([name, col, hit.rows[0]?.n]).toEqual([name, col, 0]);
      }
    }
    expect(JSON.stringify(logger.logs)).not.toContain(SECRET);
    expect(JSON.stringify(tracer.spans)).not.toContain(SECRET);
    expect(logger.logs.length).toBeGreaterThan(0);
  });
});
