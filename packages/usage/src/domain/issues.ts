import { domainError, type DomainError } from "@livespec/contracts";

export type UsageIssue = Readonly<{ path: string; message: string }>;

export type InvalidPrice = DomainError<"invalid-price"> & {
  readonly details: { readonly issues: readonly UsageIssue[] };
};

export type InvalidUsageSettings = DomainError<"invalid-settings"> & {
  readonly details: { readonly issues: readonly UsageIssue[] };
};

const summarize = (issues: readonly UsageIssue[]) =>
  issues.map((i) => `${i.path}: ${i.message}`).join("; ");

export function invalidPrice(issues: readonly UsageIssue[]): InvalidPrice {
  return domainError("invalid-price", `invalid price: ${summarize(issues)}`, {
    issues,
  }) as InvalidPrice;
}

export function invalidUsageSettings(issues: readonly UsageIssue[]): InvalidUsageSettings {
  return domainError("invalid-settings", `invalid settings: ${summarize(issues)}`, {
    issues,
  }) as InvalidUsageSettings;
}
