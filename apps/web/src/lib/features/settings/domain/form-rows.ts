/** A row of a repeated form part; `index` is its place in the field names, fixed for its lifetime. */
export type FormRow<T> = {
  readonly index: number;
  readonly initial: T;
  /** Whether the row was added after the stored ones. */
  readonly added: boolean;
};

export type FormRows<T> = { readonly rows: readonly FormRow<T>[]; readonly next: number };

export const startRows = <T>(stored: readonly T[]): FormRows<T> => ({
  rows: stored.map((initial, index) => ({ index, initial, added: false })),
  next: stored.length,
});

/** Appends a row under an index no row of the form had before. */
export const withRow = <T>(list: FormRows<T>, initial: T): FormRows<T> => ({
  rows: [...list.rows, { index: list.next, initial, added: true }],
  next: list.next + 1,
});

/** Drops the row; the others keep their index, so the submitted list has a gap. */
export const withoutRow = <T>(list: FormRows<T>, index: number): FormRows<T> => ({
  ...list,
  rows: list.rows.filter((row) => row.index !== index),
});
