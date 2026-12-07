import { isOneOf, parseId, type ModelRef } from "@livespec/contracts";
import type { IssueCollector } from "./issues.ts";

export type Obj = Readonly<Record<string, unknown>>;

export const isObject = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const CONTROL = /\p{Cc}/u;
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

export const nonEmpty = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && !CONTROL.test(v) && v.trim() === v;

/** A single path segment: no separators, no leading dot, no control characters. */
export const isSegment = (v: unknown): v is string =>
  typeof v === "string" && SEGMENT.test(v) && v !== "." && v !== "..";

export const isAbsolutePath = (v: unknown): v is string =>
  typeof v === "string" && v.startsWith("/") && !CONTROL.test(v);

export function checkModel(c: IssueCollector, path: string, value: unknown): ModelRef | undefined {
  if (!isObject(value)) {
    c.at(path, "must be an object");
    return undefined;
  }
  for (const key of Object.keys(value)) {
    if (key !== "agentId" && key !== "modelId") c.at(`${path}.${key}`, "unknown setting");
  }
  const agent = typeof value.agentId === "string" ? parseId("agent", value.agentId) : undefined;
  const agentOk = agent?.ok === true;
  if (!agentOk) c.at(`${path}.agentId`, "must be a valid agent id");
  const modelOk = nonEmpty(value.modelId);
  if (!modelOk) c.at(`${path}.modelId`, "must be a non-empty string");
  return agent?.ok === true && modelOk
    ? { agentId: agent.value, modelId: value.modelId as string }
    : undefined;
}

export function checkEnum<const T extends readonly string[]>(
  c: IssueCollector,
  path: string,
  values: T,
  value: unknown,
): value is T[number] {
  const good = isOneOf(values, value);
  if (!good) c.at(path, `must be one of ${values.join(", ")}`);
  return good;
}
