export interface MessageRow {
  readonly id: string;
  readonly row: HTMLElement;
}

/** The row of the message `id` inside `list`; `undefined` when it is not shown. */
export const rowOf = (list: HTMLElement, id: string): HTMLElement | undefined =>
  list.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`) ?? undefined;

/** The least height, in pixels, of a message that counts as in view. */
const LEAST_IN_VIEW_PX = 1;

/** The messages with at least one pixel of height in view inside `list`, from the top. */
export function messagesInView(list: HTMLElement): readonly MessageRow[] {
  const view = list.getBoundingClientRect();
  return Array.from(list.querySelectorAll<HTMLElement>("[data-message-id]")).flatMap((row) => {
    const { top, bottom } = row.getBoundingClientRect();
    const id = row.dataset["messageId"];
    const heightInView = Math.min(bottom, view.bottom) - Math.max(top, view.top);
    return id !== undefined && heightInView >= LEAST_IN_VIEW_PX ? [{ id, row }] : [];
  });
}
