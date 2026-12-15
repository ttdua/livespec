/** Anything with the redirects of a routing record, as `RoutingRecord` has. */
type RoutedMessage = { readonly redirects: readonly unknown[] };

/** 1 while the message has no routing record, else 2 plus its redirects. */
export function routingAttempt(record: RoutedMessage | undefined): number {
  return record === undefined ? 1 : 2 + record.redirects.length;
}

/** Key of the Input an attempt enqueues. */
export const chatInputKey = (projectId: string, messageId: string, attempt: number): string =>
  `chat:${projectId}:${messageId}:${attempt}`;

/** Request id of the conversation submission of an attempt (same shape as the Input key). */
export const chatRequestId = chatInputKey;
