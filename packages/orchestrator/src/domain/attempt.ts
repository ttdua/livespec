/** Anything with the redirects of a routing record, as `RoutingRecord` has. */
type RoutedMessage = { readonly redirects: readonly unknown[] };

/** 1 while the message has no routing record, else 2 plus its redirects. */
export function routingAttempt(record: RoutedMessage | undefined): number {
  return record === undefined ? 1 : 2 + record.redirects.length;
}

/** `{ id, attempt }` for each id that has a record, in `ids` order; `records` is index-aligned with `ids`. */
export function routedAttempts(
  ids: readonly string[],
  records: readonly (RoutedMessage | undefined)[],
): readonly { id: string; attempt: number }[] {
  return ids.flatMap((id, i) => {
    const record = records[i];
    return record === undefined ? [] : [{ id, attempt: routingAttempt(record) }];
  });
}

/**
 * Key of the Input an attempt enqueues to a change: the same for a replay to that change, also when
 * its main session was replaced, and another one for any other change.
 */
export const chatInputKey = (
  projectId: string,
  messageId: string,
  attempt: number,
  changeId: string,
): string => `chat:${projectId}:${messageId}:${attempt}:${changeId}`;

/** Request id of the conversation submission of an attempt. */
export const chatRequestId = (projectId: string, messageId: string, attempt: number): string =>
  `chat:${projectId}:${messageId}:${attempt}`;
