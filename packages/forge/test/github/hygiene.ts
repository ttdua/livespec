import { isRecord } from "@livespec/contracts";
import { scrubEmails, type Exchange } from "../support/cassette.ts";

function keepOnlyRepo(body: unknown, repo: string): unknown {
  if (!Array.isArray(body)) return body;
  return body.filter((r: unknown) => isRecord(r) && r["full_name"] === repo);
}

/** Keeps only the sandbox repo in `/user/repos` answers and redacts e-mail addresses. */
export function githubHygiene(repo: string): (ex: Exchange) => Exchange {
  return (ex) => {
    const path = ex.request.path.split("?")[0];
    const body = path === "/user/repos" ? keepOnlyRepo(ex.response.body, repo) : ex.response.body;
    const response = { ...ex.response, ...(body === undefined ? {} : { body: scrubEmails(body) }) };
    return { request: ex.request, response };
  };
}
