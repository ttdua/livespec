export type DomainError<C extends string> = {
  readonly code: C;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
};

export function domainError<C extends string>(
  code: C,
  message: string,
  details?: Record<string, unknown>,
): DomainError<C> {
  return details === undefined ? { code, message } : { code, message, details };
}
