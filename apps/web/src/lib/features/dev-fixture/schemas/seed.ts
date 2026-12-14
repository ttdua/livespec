import {
  array,
  literal,
  boolean,
  integer,
  maxValue,
  minValue,
  number,
  maxLength,
  minLength,
  nullable,
  object,
  optional,
  picklist,
  pipe,
  regex,
  union,
  string,
} from "valibot";
import { FORGE_ERROR_CODES, GIT_ERROR_CODES } from "./codes.ts";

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
  behaviour: union([
    literal("succeed"),
    literal("existing"),
    picklist(GIT_ERROR_CODES.map((code) => `fail:${code}` as const)),
    pipe(string(), regex(/^pause-at:\d{1,3}$/)),
  ]),
});

export const seedOrchestratorModelSchema = object({ modelId: text });

export const seedEnvironmentSchema = object({
  gitVersion: nullable(pipe(string(), maxLength(100))),
});

export const seedProjectsSchema = object({
  count: pipe(number(), integer(), minValue(1), maxValue(50)),
});
