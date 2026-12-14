import {
  array,
  boolean,
  maxLength,
  minLength,
  nullable,
  object,
  optional,
  picklist,
  pipe,
  regex,
  string,
} from "valibot";

const FORGE_ERROR_CODES = [
  "not-found",
  "unauthorized",
  "conflict",
  "invalid",
  "rate-limited",
  "unavailable",
] as const;

const name = pipe(string(), regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/), maxLength(60));
const text = pipe(string(), minLength(1), maxLength(200));

export const seedAccountsSchema = object({
  github: pipe(array(name), maxLength(20)),
  gitea: pipe(array(name), maxLength(20)),
  ghFails: optional(picklist(FORGE_ERROR_CODES)),
});

export const seedConnectionSchema = object({
  ref: text,
  scopes: pipe(array(text), maxLength(20)),
  checkFails: optional(picklist(FORGE_ERROR_CODES)),
});

export const seedRepositoriesSchema = object({
  connection: text,
  repos: pipe(
    array(
      object({
        name: pipe(string(), regex(/^[^/\s]+\/[^/\s]+$/), maxLength(120)),
        push: optional(boolean()),
        issues: optional(boolean()),
      }),
    ),
    maxLength(200),
  ),
});

export const seedCloneSchema = object({
  behaviour: pipe(string(), regex(/^(succeed|existing|fail:[a-z-]+|pause-at:\d{1,3})$/)),
});

export const seedOrchestratorModelSchema = object({ modelId: text });

export const seedEnvironmentSchema = object({
  gitVersion: nullable(pipe(string(), maxLength(100))),
});
