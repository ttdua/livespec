import { err, isOneOf, ok, type Result } from "@livespec/contracts";
import { isObject, isPositiveInteger, nonEmpty } from "./fields.ts";
import { IssueCollector, invalidProvider, type InvalidProvider } from "./issues.ts";
import {
  KEY_HEADERS,
  PROVIDER_AUTH_MODES,
  PROVIDER_WIRES,
  type OrchestratorProvider,
  type ProviderModel,
} from "./orchestrator-providers.ts";

const ID_PATTERN = /^[a-z0-9-]{1,64}$/;
const HTTP_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const SECRET_HEADERS = new Set(["authorization", "x-api-key"]);

function checkBaseUrl(c: IssueCollector, raw: unknown, wire: unknown): string | undefined {
  if (typeof raw !== "string") {
    c.at("baseUrl", "must be an absolute http or https URL");
    return undefined;
  }
  const url = URL.parse(raw);
  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) {
    c.at("baseUrl", "must be an absolute http or https URL");
    return undefined;
  }
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") {
    c.at("baseUrl", "must not carry user info, a query or a fragment");
    return undefined;
  }
  const trimmed = raw.replace(/\/+$/, "");
  if (wire === "anthropic-messages" && !trimmed.endsWith("/v1")) {
    c.at("baseUrl", "must end with /v1 on the anthropic-messages wire");
    return undefined;
  }
  return trimmed;
}

function checkHeaders(c: IssueCollector, raw: unknown): Record<string, string> | undefined {
  if (!isObject(raw)) {
    c.at("headers", "must be an object of header names to values");
    return undefined;
  }
  const headers: Record<string, string> = {};
  let valid = true;
  for (const [name, value] of Object.entries(raw)) {
    const path = `headers.${name}`;
    if (SECRET_HEADERS.has(name.toLowerCase())) {
      c.at(path, "is reserved for the provider key");
      valid = false;
    } else if (!HTTP_TOKEN.test(name)) {
      c.at(path, "must be an HTTP token");
      valid = false;
    } else if (typeof value !== "string" || value.length === 0) {
      c.at(path, "must be a non-empty string");
      valid = false;
    } else {
      headers[name] = value;
    }
  }
  return valid ? headers : undefined;
}

function checkModel(
  c: IssueCollector,
  raw: unknown,
  at: string,
  seen: Set<string>,
): ProviderModel | undefined {
  if (!isObject(raw)) {
    c.at(at, "must be an object");
    return undefined;
  }
  const { id, name, contextWindow, maxTokens, reasoning } = raw;
  let idOk = nonEmpty(id);
  if (!nonEmpty(id)) c.at(`${at}.id`, "must be a non-empty string");
  else if (seen.has(id)) {
    c.at(`${at}.id`, "is declared twice");
    idOk = false;
  } else seen.add(id);
  if (!nonEmpty(name)) c.at(`${at}.name`, "must be a non-empty string");
  if (!isPositiveInteger(contextWindow)) c.at(`${at}.contextWindow`, "must be a positive integer");
  if (!isPositiveInteger(maxTokens)) c.at(`${at}.maxTokens`, "must be a positive integer");
  if (typeof reasoning !== "boolean") c.at(`${at}.reasoning`, "must be a boolean");
  if (
    !idOk ||
    !nonEmpty(id) ||
    !nonEmpty(name) ||
    !isPositiveInteger(contextWindow) ||
    !isPositiveInteger(maxTokens) ||
    typeof reasoning !== "boolean"
  ) {
    return undefined;
  }
  return { id, name, contextWindow, maxTokens, reasoning };
}

function checkModels(c: IssueCollector, raw: unknown): readonly ProviderModel[] | undefined {
  if (!Array.isArray(raw)) {
    c.at("models", "must be an array");
    return undefined;
  }
  const seen = new Set<string>();
  const checked = raw.map((m: unknown, i) => checkModel(c, m, `models.${i}`, seen));
  return checked.every((m) => m !== undefined) ? checked : undefined;
}

type Common = { id: string; name: string };

function checkCommon(
  c: IssueCollector,
  o: Readonly<Record<string, unknown>>,
  idAllowed: (id: string) => boolean,
): Common | undefined {
  const { id, name } = o;
  const idOk = typeof id === "string" && ID_PATTERN.test(id) && idAllowed(id);
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    c.at("id", "must be 1 to 64 lower-case letters, digits or -");
  } else if (!idAllowed(id)) {
    c.at("id", "is not usable for this provider kind");
  }
  if (!nonEmpty(name)) c.at("name", "must be a non-empty string");
  return idOk && nonEmpty(name) && typeof id === "string" ? { id, name } : undefined;
}

function checkCustom(
  c: IssueCollector,
  o: Readonly<Record<string, unknown>>,
  builtinIds: ReadonlySet<string>,
): OrchestratorProvider | undefined {
  const common = checkCommon(c, o, (id) => !builtinIds.has(id));
  const { wire, auth, keyHeader } = o;
  if (!isOneOf(PROVIDER_WIRES, wire)) c.at("wire", `must be one of ${PROVIDER_WIRES.join(", ")}`);
  if (!isOneOf(PROVIDER_AUTH_MODES, auth)) {
    c.at("auth", `must be one of ${PROVIDER_AUTH_MODES.join(", ")}`);
  }
  if (!isOneOf(KEY_HEADERS, keyHeader)) {
    c.at("keyHeader", `must be one of ${KEY_HEADERS.join(", ")}`);
  } else if (keyHeader === "x-api-key" && wire !== "anthropic-messages") {
    c.at("keyHeader", "x-api-key is allowed on the anthropic-messages wire only");
  }
  const baseUrl = checkBaseUrl(c, o.baseUrl, wire);
  const headers = checkHeaders(c, o.headers);
  const models = checkModels(c, o.models);
  if (
    common === undefined ||
    !isOneOf(PROVIDER_WIRES, wire) ||
    !isOneOf(PROVIDER_AUTH_MODES, auth) ||
    !isOneOf(KEY_HEADERS, keyHeader) ||
    baseUrl === undefined ||
    headers === undefined ||
    models === undefined ||
    c.issues.length > 0
  ) {
    return undefined;
  }
  return { kind: "custom", ...common, wire, baseUrl, headers, auth, keyHeader, models };
}

/**
 * Validates an untrusted provider; trims a trailing `/` from the custom base URL.
 * Reports every defect with its field path and stores nothing.
 */
export function validateProvider(
  input: unknown,
  builtinIds: ReadonlySet<string>,
): Result<OrchestratorProvider, InvalidProvider> {
  const c = new IssueCollector();
  const kind = isObject(input) ? input.kind : undefined;
  let provider: OrchestratorProvider | undefined;
  if (!isObject(input) || (kind !== "builtin" && kind !== "custom")) {
    c.at("kind", "must be builtin or custom");
  } else if (kind === "builtin") {
    const common = checkCommon(c, input, (id) => builtinIds.has(id));
    if (common !== undefined) provider = { kind, ...common };
  } else {
    provider = checkCustom(c, input, builtinIds);
  }
  return provider !== undefined && c.issues.length === 0
    ? ok(provider)
    : err(invalidProvider(c.issues));
}
