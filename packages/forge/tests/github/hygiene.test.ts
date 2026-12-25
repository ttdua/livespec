import { expect, test } from "bun:test";
import { githubHygiene } from "./hygiene.ts";

test("keeps only the sandbox repo in /user/repos and redacts emails", () => {
  const body = [
    { full_name: "acme/app", owner: { email: "a@b.c" } },
    { full_name: "other/secret" },
  ];
  const out = githubHygiene("acme/app")({
    request: { method: "GET", path: "/user/repos?per_page=100" },
    response: { status: 200, headers: {}, body },
  });
  expect(out.response.body).toEqual([
    { full_name: "acme/app", owner: { email: "redacted@example.invalid" } },
  ]);
});

test("the token of a raw content URL is redacted at any depth", () => {
  const url = "https://raw.example/acme/app/x/a.txt?token=SECRET";
  const out = githubHygiene("acme/app")({
    request: { method: "PUT", path: "/repos/acme/app/contents/a.txt" },
    response: { status: 201, headers: {}, body: { content: { download_url: url, urls: [url] } } },
  });
  const clean = "https://raw.example/acme/app/x/a.txt?token=***";
  expect(out.response.body).toEqual({ content: { download_url: clean, urls: [clean] } });
});
