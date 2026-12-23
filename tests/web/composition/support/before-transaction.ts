import type { Store } from "../../../../apps/web/src/lib/server/composition/tokens.ts";

/** Runs `hook` just before the next transaction of `db` begins; later ones are untouched. */
export function beforeNextTransaction(db: Store, hook: () => Promise<void>): void {
  const open = db.transaction.bind(db);
  db.transaction = () => {
    db.transaction = open;
    const builder = open();
    const execute = builder.execute.bind(builder);
    builder.execute = async (work) => {
      await hook();
      return execute(work);
    };
    return builder;
  };
}
