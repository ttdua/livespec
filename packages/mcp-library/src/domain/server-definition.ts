import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import {
  MAX_NAME_LENGTH,
  MAX_VARIABLES,
  NAME_PATTERN,
  RESERVED_NAMES,
  type ServerDefinition,
  type ServerTransport,
} from "./values.ts";

const PLACEHOLDER = /\$\{([^}]*)\}/g;

/** Names of the `${NAME}` placeholders in a template, in order. */
export const placeholders = (template: string): string[] =>
  [...template.matchAll(PLACEHOLDER)].map((m) => m[1] ?? "");

/** Replaces each `${NAME}` placeholder with its value, or "" when unknown. */
export const substitutePlaceholders = (template: string, values: ReadonlyMap<string, string>) =>
  template.replace(PLACEHOLDER, (_m, name: string) => values.get(name) ?? "");

type Invalid = DomainError<"invalid-server">;
type Checked<T> = Result<T, Invalid>;

const VARIABLE_PATTERN = /^[A-Z_][A-Z0-9_]*$/;
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const ABSOLUTE_PATH = /^(\/|[A-Za-z]:[\\/])/;
const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

const invalid = (field: string, message: string) =>
  err(domainError("invalid-server", message, { field }));

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isStringList = (v: unknown): v is readonly string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

function checkName(name: unknown): Checked<string> {
  if (typeof name !== "string") return invalid("name", "name must be a string");
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    return invalid("name", `name must be 1 to ${MAX_NAME_LENGTH} characters`);
  }
  if (!NAME_PATTERN.test(name))
    return invalid("name", "name must be lowercase letters, digits and single hyphens");
  if (RESERVED_NAMES.has(name)) return invalid("name", `name ${name} is reserved`);
  return ok(name);
}

function checkVariables(input: unknown): Checked<readonly string[]> {
  if (!isStringList(input)) return invalid("variables", "variables must be a list of names");
  if (input.length > MAX_VARIABLES) {
    return invalid("variables", `at most ${MAX_VARIABLES} variables are allowed`);
  }
  if (new Set(input).size !== input.length) return invalid("variables", "variables must be unique");
  const bad = input.find((v) => !VARIABLE_PATTERN.test(v));
  if (bad !== undefined) return invalid("variables", `invalid variable name: ${bad}`);
  return ok(input);
}

function checkStdio(t: Record<string, unknown>): Checked<ServerTransport> {
  const { command, args } = t;
  if (typeof command !== "string" || command.length === 0) {
    return invalid("command", "command must not be empty");
  }
  if (!ABSOLUTE_PATH.test(command)) return invalid("command", "command must be an absolute path");
  if (args !== undefined && !isStringList(args)) return invalid("args", "args must be strings");
  return ok({ kind: "stdio", command, args: args ?? [] });
}

function checkUrl(url: unknown): Checked<string> {
  if (typeof url !== "string") return invalid("url", "url must be a string");
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return invalid("url", "url does not parse");
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return invalid("url", "url must not hold credentials");
  }
  const secure = parsed.protocol === "https:";
  const local = parsed.protocol === "http:" && LOCAL_HOSTS.has(parsed.host.replace(/:\d+$/, ""));
  if (!secure && !local) return invalid("url", "url must use https, or http on a local host");
  return ok(url);
}

function checkHeader(name: string, value: unknown, declared: ReadonlySet<string>): Checked<string> {
  if (!HEADER_NAME.test(name)) return invalid("headers", `invalid header name: ${name}`);
  const field = `headers.${name}`;
  if (typeof value !== "string") return invalid(field, "header value must be a string");
  if (/[\r\n]/.test(value)) return invalid(field, "header value must not hold CR or LF");
  for (const name of placeholders(value)) {
    if (!declared.has(name)) return invalid(field, `undeclared variable: ${name}`);
  }
  return ok(value);
}

function checkHttp(
  t: Record<string, unknown>,
  declared: ReadonlySet<string>,
): Checked<ServerTransport> {
  const url = checkUrl(t.url);
  if (!url.ok) return url;
  const raw = t.headers ?? {};
  if (!isRecord(raw)) return invalid("headers", "headers must be an object");
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    const checked = checkHeader(name, value, declared);
    if (!checked.ok) return checked;
    headers[name] = checked.value;
  }
  return ok({ kind: "http", url: url.value, headers });
}

function checkTransport(input: unknown, declared: ReadonlySet<string>): Checked<ServerTransport> {
  if (!isRecord(input)) return invalid("transport", "transport must be an object");
  if (input.kind === "stdio") return checkStdio(input);
  if (input.kind === "http") return checkHttp(input, declared);
  return invalid("transport", "transport kind must be stdio or http");
}

export function validateServer(input: unknown): Result<ServerDefinition, Invalid> {
  if (!isRecord(input)) return invalid("name", "server definition must be an object");
  const name = checkName(input.name);
  if (!name.ok) return name;
  const variables = checkVariables(input.variables ?? []);
  if (!variables.ok) return variables;
  const transport = checkTransport(input.transport, new Set(variables.value));
  if (!transport.ok) return transport;
  return ok({ name: name.value, transport: transport.value, variables: variables.value });
}
