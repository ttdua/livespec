import { isRecord } from "@livespec/contracts";
import { scrubEmails, type Exchange } from "../support/cassette.ts";

function keepOnlyRepo(body: unknown, repo: string): unknown {
  if (!Array.isArray(body)) return body;
  return body.filter((r: unknown) => isRecord(r) && r["full_name"] === repo);
}

const URL_TOKEN = /([?&]token=)[^&\s"]+/g;

/** Redacts the `token` parameter of every URL, at any depth: raw content URLs of a private repo have one. */
function scrubUrlTokens(value: unknown): unknown {
  if (typeof value === "string") return value.replace(URL_TOKEN, "$1***");
  if (Array.isArray(value)) return value.map(scrubUrlTokens);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, item]) => [k, scrubUrlTokens(item)]));
}

/** Keeps only the sandbox repo in `/user/repos` answers, redacts e-mail addresses and URL tokens. */
export function githubHygiene(repo: string): (ex: Exchange) => Exchange {
  return (ex) => {
    const path = ex.request.path.split("?")[0];
    const body = path === "/user/repos" ? keepOnlyRepo(ex.response.body, repo) : ex.response.body;
    const response = {
      ...ex.response,
      ...(body === undefined ? {} : { body: scrubUrlTokens(scrubEmails(body)) }),
    };
    return { request: ex.request, response };
  };
}
