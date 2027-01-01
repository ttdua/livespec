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

/** Runs `hook` just before the `n`th transaction of `db` from now begins, counting from 1. */
export function beforeNthTransaction(db: Store, n: number, hook: () => Promise<void>): void {
  beforeNextTransaction(db, async () => {
    if (n <= 1) await hook();
    else beforeNthTransaction(db, n - 1, hook);
  });
}

/** The number of transactions of `db` opened while `run` runs. */
export async function countTransactions(db: Store, run: () => Promise<unknown>): Promise<number> {
  const open = db.transaction.bind(db);
  let opened = 0;
  db.transaction = () => {
    opened += 1;
    return open();
  };
  try {
    await run();
  } finally {
    db.transaction = open;
  }
  return opened;
}
