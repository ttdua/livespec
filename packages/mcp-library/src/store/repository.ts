import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import { denialsRepository } from "./denials-repository.ts";
import { optInsRepository } from "./opt-ins-repository.ts";
import { reportsRepository } from "./reports-repository.ts";
import type { McpLibraryTables } from "./schema.ts";
import { serversRepository } from "./servers-repository.ts";

export type McpLibraryRepository = ReturnType<typeof mcpLibraryRepository>;

export function mcpLibraryRepository(db: Kysely<OutboxTables & McpLibraryTables>) {
  return {
    servers: serversRepository(db),
    optIns: optInsRepository(db),
    reports: reportsRepository(db),
    denials: denialsRepository(db),
  };
}
