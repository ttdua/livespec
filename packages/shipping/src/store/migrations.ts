import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const shippingMigrations: ModuleMigrations = {
  module: "shipping",
  migrations: {
    "202701050000_shipping_create_shipments": {
      up: async (trx) => {
        await sql`
          create table shipment (
            change_id text primary key,
            project_id text not null,
            request_id text not null,
            approved_head text,
            version integer not null,
            stage text not null,
            pull text,
            merge_sha text,
            problem text,
            approval_waiting integer
          )
        `.execute(trx);
        await sql`create index shipment_project on shipment (project_id)`.execute(trx);
        await sql`create index shipment_stage on shipment (stage)`.execute(trx);
      },
    },
  },
};
