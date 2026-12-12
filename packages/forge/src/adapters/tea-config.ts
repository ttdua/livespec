import { isRecord } from "@livespec/contracts";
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

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function parseLogins(text: string): TeaLogin[] {
  let doc: unknown;
  try {
    doc = Bun.YAML.parse(text);
  } catch {
    return [];
  }
  const logins = isRecord(doc) ? doc["logins"] : undefined;
  if (!Array.isArray(logins)) return [];
  const result: TeaLogin[] = [];
  for (const e of logins as readonly unknown[]) {
    if (!isRecord(e)) continue;
    const name = str(e["name"]);
    const url = str(e["url"]);
    if (name === "" || url === "") continue;
    result.push({ name, url, user: str(e["user"]), token: str(e["token"]) });
  }
  return result;
}
