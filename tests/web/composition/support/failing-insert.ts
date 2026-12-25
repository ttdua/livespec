import { Database } from "bun:sqlite";

/** Runs `work` while every insert into `table` of the store fails with `boom`. */
export async function whileInsertFails<T>(
  storePath: string,
  table: string,
  work: () => Promise<T>,
): Promise<T> {
  using db = new Database(storePath);
  db.run(`create trigger fail_write before insert on ${table}
    begin select raise(abort, 'boom'); end`);
  try {
    return await work();
  } finally {
    db.run("drop trigger fail_write");
  }
}
