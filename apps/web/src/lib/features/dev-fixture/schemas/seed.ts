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
  /** `gh` lists the accounts this many times, then lists none: the account is gone for later calls. */
  dropAfterListings: optional(pipe(number(), integer(), minValue(0), maxValue(20))),
});

export const seedConnectionSchema = object({
  ref: text,
  scopes: pipe(array(text), maxLength(20)),
  checkFails: optional(picklist(FORGE_ERROR_CODES)),
});

const seedRepository = object({
  name: pipe(string(), regex(/^[^/\s]+\/[^/\s]+$/), maxLength(120)),
  push: optional(boolean()),
  issues: optional(boolean()),
});

export const seedRepositoriesSchema = object({
  connection: text,
  repos: pipe(array(seedRepository), maxLength(200)),
  /** Created on the forge after the listing was cached: a search finds them only after Refresh. */
  afterListing: optional(pipe(array(seedRepository), maxLength(200))),
});

const cloneBehaviour = union([
  literal("succeed"),
  literal("existing"),
  picklist(GIT_ERROR_CODES.map((code) => `fail:${code}` as const)),
  pipe(string(), regex(/^pause-at:\d{1,3}$/)),
]);

export const seedCloneSchema = object({
  behaviour: cloneBehaviour,
  /** The behaviour of every clone after the first one. */
  later: optional(cloneBehaviour),
});

export const seedOrchestratorModelSchema = object({ modelId: text });

export const seedEnvironmentSchema = object({
  gitVersion: nullable(pipe(string(), maxLength(100))),
});

export const seedProjectsSchema = object({
  /** `acme/bulk-<n>` projects. */
  count: optional(pipe(number(), integer(), minValue(1), maxValue(50))),
  /** Named projects (`owner/name` on github.com) with their connection reference. */
  repositories: optional(
    pipe(array(object({ name: seedRepository.entries.name, connection: text })), maxLength(50)),
  ),
});

export const BOARD_SCENARIOS = [
  "flow-order",
  "phases-only",
  "closed",
  "ordering",
  "reasons",
  "actions",
  "shapings",
  "count",
  "missing-pack",
  "two-reviews",
  "linked-issue",
] as const;

export const seedBoardSchema = object({
  scenario: picklist(BOARD_SCENARIOS),
  count: optional(pipe(number(), integer(), minValue(1), maxValue(100))),
});

export const setBoardSignalSchema = object({
  projectId: text,
  changeId: optional(text),
  shapingId: optional(text),
  reasons: pipe(
    array(
      object({
        code: picklist(["open-request", "external-wait", "system-problem", "work-queued"]),
        detail: optional(text),
      }),
    ),
    maxLength(10),
  ),
});

export const setShippingProblemSchema = object({
  projectId: text,
  changeId: text,
  message: text,
});

export const linkBoardIssueSchema = object({
  projectId: text,
  changeId: text,
  issue: pipe(number(), integer(), minValue(1)),
});

export const addBoardChangeSchema = object({
  projectId: text,
  name: pipe(string(), regex(/^[a-z0-9]+(-[a-z0-9]+)*$/), maxLength(60)),
});

export const seedWaitingRequestSchema = object({
  projectId: pipe(string(), minLength(1)),
  requestId: pipe(string(), minLength(1), maxLength(64)),
  ask: pipe(string(), minLength(1), maxLength(500)),
  whyNow: pipe(string(), minLength(1), maxLength(500)),
  round: optional(pipe(number(), integer(), minValue(1))),
});
