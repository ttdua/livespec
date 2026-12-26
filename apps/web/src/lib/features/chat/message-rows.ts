export interface MessageRow {
  readonly id: string;
  readonly row: HTMLElement;
}

/** The row of the message `id` inside `list`; `undefined` when it is not shown. */
export const rowOf = (list: HTMLElement, id: string): HTMLElement | undefined =>
  list.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`) ?? undefined;

/** The messages at least partly in view inside `list`, from the top. */
export function messagesInView(list: HTMLElement): readonly MessageRow[] {
  const view = list.getBoundingClientRect();
  return Array.from(list.querySelectorAll<HTMLElement>("[data-message-id]")).flatMap((row) => {
    const { top, bottom } = row.getBoundingClientRect();
    const id = row.dataset["messageId"];
    return id !== undefined && bottom > view.top && top < view.bottom ? [{ id, row }] : [];
  });
}
