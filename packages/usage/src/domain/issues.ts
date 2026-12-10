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

const invalid = <C extends "invalid-price" | "invalid-settings">(
  code: C,
  label: string,
  issues: readonly UsageIssue[],
) => domainError(code, `${label}: ${summarize(issues)}`, { issues });

export const invalidPrice = (issues: readonly UsageIssue[]): InvalidPrice =>
  invalid("invalid-price", "invalid price", issues) as InvalidPrice;

export const invalidUsageSettings = (issues: readonly UsageIssue[]): InvalidUsageSettings =>
  invalid("invalid-settings", "invalid settings", issues) as InvalidUsageSettings;
