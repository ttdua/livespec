import * as v from "valibot";
import type { TeaLogin } from "../domain/account.ts";
import type { TeaLogins } from "../ports.ts";

/** Reads tea logins from the first readable config path; never runs `tea`. */
export function createTeaLogins(paths: readonly string[]): TeaLogins {
  return {
    async list() {
      for (const path of paths) {
        const text = await readText(path);
        if (text !== undefined) return parseLogins(text);
      }
      return [];
    },
  };
}

async function readText(path: string): Promise<string | undefined> {
  try {
    return await Bun.file(path).text();
  } catch {
    return undefined;
  }
}

/** Logins are read leniently: a field of another type counts as absent. */
const TextSchema = v.fallback(v.string(), "");
const LoginSchema = v.object({
  name: TextSchema,
  url: TextSchema,
  user: TextSchema,
  token: TextSchema,
});
const ConfigSchema = v.object({ logins: v.array(v.unknown()) });

function parseLogins(text: string): TeaLogin[] {
  let doc: unknown;
  try {
    doc = Bun.YAML.parse(text);
  } catch {
    return [];
  }
  const config = v.safeParse(ConfigSchema, doc);
  if (!config.success) return [];
  const result: TeaLogin[] = [];
  for (const entry of config.output.logins) {
    const login = v.safeParse(LoginSchema, entry);
    if (!login.success || login.output.name === "" || login.output.url === "") continue;
    result.push(login.output);
  }
  return result;
}
