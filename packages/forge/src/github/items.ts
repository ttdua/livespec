import * as v from "valibot";
import {
  domainError,
  err,
  ok,
  type Async,
  type ForgeErrorCode,
  type ForgeItem,
  type RepoRef,
} from "@livespec/contracts";
import { graphqlFailure } from "./graphql.ts";
import type { GithubHttp } from "./http.ts";

type F<T> = Async<T, ForgeErrorCode>;

const NUMBERS_PER_REQUEST = 50;
const ITEM_FIELDS = "number title body state url";

const ItemSchema = v.object({
  __typename: v.picklist(["Issue", "PullRequest"]),
  number: v.number(),
  title: v.string(),
  body: v.string(),
  state: v.picklist(["OPEN", "CLOSED", "MERGED"]),
  url: v.string(),
});

const DataSchema = v.object({
  repository: v.nullable(v.record(v.string(), v.nullable(ItemSchema))),
});

const STATES = { OPEN: "open", CLOSED: "closed", MERGED: "merged" } as const;

function toItem(node: v.InferOutput<typeof ItemSchema>): ForgeItem {
  return {
    number: node.number,
    kind: node.__typename === "Issue" ? "issue" : "pull-request",
    title: node.title,
    body: node.body,
    state: STATES[node.state],
    url: node.url,
  };
}

function itemsQuery(numbers: readonly number[]): string {
  const selection = `__typename ... on Issue { ${ITEM_FIELDS} } ... on PullRequest { ${ITEM_FIELDS} }`;
  const aliases = numbers.map((n) => `n${n}: issueOrPullRequest(number: ${n}) { ${selection} }`);
  return `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${aliases.join(" ")} } }`;
}

async function readChunk(
  http: GithubHttp,
  repo: RepoRef,
  numbers: readonly number[],
): F<readonly ForgeItem[]> {
  const answer = await http.graphql(
    {
      op: "getItems",
      query: itemsQuery(numbers),
      variables: { owner: repo.owner, name: repo.name },
    },
    DataSchema,
  );
  if (!answer.ok) return answer;
  const failure = graphqlFailure("getItems", answer.value.errors);
  if (failure !== undefined) return err(failure);
  const repository = answer.value.data?.repository;
  if (repository === undefined || repository === null) {
    return err(domainError("unavailable", "GitHub getItems answered no repository"));
  }
  return ok(Object.values(repository).flatMap((node) => (node === null ? [] : [toItem(node)])));
}

/** Reads the distinct numbers in requests of at most 50, one after another. */
export async function getItems(
  http: GithubHttp,
  repo: RepoRef,
  numbers: readonly number[],
): F<readonly ForgeItem[]> {
  const distinct = [...new Set(numbers)];
  const items: ForgeItem[] = [];
  for (let from = 0; from < distinct.length; from += NUMBERS_PER_REQUEST) {
    const chunk = await readChunk(http, repo, distinct.slice(from, from + NUMBERS_PER_REQUEST));
    if (!chunk.ok) return chunk;
    items.push(...chunk.value);
  }
  return ok(items);
}
